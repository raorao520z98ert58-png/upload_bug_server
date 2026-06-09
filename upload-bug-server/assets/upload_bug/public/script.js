let selectedFiles = [];
let allFiles = [];
let currentRenameMode = null;
let categories = [];
let customCategories = [];
let expandedCategory = null;
let commonExtensions = [];

// 框选相关变量
let isSelecting = false;
let selectionStartX = 0;
let selectionStartY = 0;
let selectionBox = null;
let mainContent = null;
let tempSelectedPaths = new Set(); // 临时记录框选过程中选中的文件路径
let previousSelection = []; // 保存框选前的选择状态
let isSelectingComplete = false; // 标记框选是否刚完成，用于防止全局点击清除选择

async function loadFolders() {
  try {
    const response = await fetch('/api/folders');
    const folders = await response.json();
    renderFolderList(folders);
  } catch (error) {
    console.error('Error loading folders:', error);
    document.getElementById('folderList').innerHTML =
      '<div class="loading">加载文件夹列表失败</div>';
  }
}

async function loadCategories() {
  try {
    const response = await fetch('/api/categories');
    customCategories = await response.json();
    if (!Array.isArray(customCategories)) {
      customCategories = [];
    }
    customCategories = customCategories.map(cat => {
      if (typeof cat === 'string') {
        return { name: cat, method: 'extension', filters: { extensions: [] }, whitelist: [] };
      }
      if (cat.method === undefined) {
        cat.method = 'extension';
        cat.filters = cat.filters || { extensions: [] };
      }
      // 确保 whitelist 字段存在
      if (!cat.whitelist) {
        cat.whitelist = [];
      }
      return cat;
    });
  } catch (error) {
    console.error('Error loading categories:', error);
    customCategories = [];
  }
}

async function loadCommonExtensions() {
  try {
    const response = await fetch('/api/common-extensions');
    commonExtensions = await response.json();
    if (!Array.isArray(commonExtensions)) {
      commonExtensions = ['png', 'jpg', 'jpeg', 'gif', 'txt', 'md', 'pdf', 'zip', 'mp4', 'mp3'];
    }
  } catch (error) {
    console.error('Error loading common extensions:', error);
    commonExtensions = ['png', 'jpg', 'jpeg', 'gif', 'txt', 'md', 'pdf', 'zip', 'mp4', 'mp3'];
  }
}

function renderFolderList(folders) {
  const folderList = document.getElementById('folderList');
  if (folders.length === 0) {
    folderList.innerHTML = '<div class="empty-folder">暂无监控文件夹</div>';
    return;
  }
  folderList.innerHTML = folders.map((folder, index) => `
    <div class="folder-item" data-folder-id="${index}">
      <span class="folder-icon">📁</span>
      <span class="folder-name">${escapeHtml(folder.name)}</span>
      <button class="remove-folder-btn" onclick="removeFolder(${index})" title="移除文件夹">×</button>
    </div>
  `).join('');
}

function showAddFolderModal() {
  document.getElementById('addFolderModal').style.display = 'flex';
  setTimeout(() => document.getElementById('folderPathInput').focus(), 100);
}

function closeAddFolderModal() {
  document.getElementById('addFolderModal').style.display = 'none';
  document.getElementById('folderPathInput').value = '';
}

async function confirmAddFolder() {
  const folderPath = document.getElementById('folderPathInput').value.trim();
  if (!folderPath) { alert('请输入文件夹路径'); return; }
  try {
    const response = await fetch('/api/folders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folderPath })
    });
    const data = await response.json();
    if (data.success) {
      closeAddFolderModal();
      loadFolders();
      loadFiles();
    } else {
      alert(data.error || '添加失败');
    }
  } catch (error) {
    console.error('Error adding folder:', error);
    alert('添加失败: ' + error.message);
  }
}

async function removeFolder(index) {
  if (!confirm('确定要移除这个监控文件夹吗？')) return;
  try {
    const response = await fetch(`/api/folders/${index}`, { method: 'DELETE' });
    const data = await response.json();
    if (data.success) { loadFolders(); loadFiles(); }
    else { alert(data.error || '移除失败'); }
  } catch (error) {
    console.error('Error removing folder:', error);
    alert('移除失败: ' + error.message);
  }
}

async function loadFiles() {
  try {
    const response = await fetch('/api/files');
    allFiles = await response.json();
    document.getElementById('fileCount').textContent = `共 ${allFiles.length} 个文件`;
    groupFilesByFolder(allFiles);
  } catch (error) {
    console.error('Error loading files:', error);
    document.getElementById('fileGrid').innerHTML =
      '<p class="loading">加载文件失败，请检查服务器是否运行</p>';
  }
}

function groupFilesByFolder(files) {
  const groups = {};

  const persistentCustomCategories = customCategories.map((cat, index) => ({
    id: index,
    name: cat.name || cat,
    isCustom: true,
    isManual: true,
    isPersistent: true,
    method: cat.method || 'extension',
    filters: cat.filters || { extensions: [] },
    whitelist: cat.whitelist || []
  }));

  const existingCustomCategories = categories.filter(c => c.isCustom && c.isManual && !c.isPersistent);
  const existingCustomNames = existingCustomCategories.map(c => c.name);
  const newCustomCategories = persistentCustomCategories.filter(c => !existingCustomNames.includes(c.name));
  const allCustomCategories = [...existingCustomCategories, ...newCustomCategories];

  // 只保留用户创建的分类，不显示文件夹分类
  categories = allCustomCategories;
  let categoryId = 0;
  categories = categories.map(c => ({ ...c, id: categoryId++ }));

  // 添加文件夹分类（用于文件网格显示，不出现在右侧分类树）
  const folderNames = [...new Set(files.map(f => f.sourceFolderName))];
  const folderCategories = folderNames.map(name => ({
    id: categoryId++,
    name: name,
    isCustom: false,
    isManual: false,
    isPersistent: false
  }));

  // 第一步：优先收集白名单中的文件路径（文件只能属于一个分类的白名单）
  const whitelistMap = {}; // 文件路径 -> 分类名
  allCustomCategories.forEach(cat => {
    const whitelist = cat.whitelist || [];
    whitelist.forEach(filePath => {
      // 如果文件已经在另一个分类的白名单中，则不覆盖（保持第一个匹配的）
      if (!(filePath in whitelistMap)) {
        whitelistMap[filePath] = cat.name;
      }
    });
  });

  // 第二步：将文件填入各用户分类组（白名单优先，且文件只能属于一个分类）
  // 我们需要追踪哪些文件已经被添加到自定义分类中，避免重复
  const addedToCustomCategories = new Set();
  
  allCustomCategories.forEach(cat => {
    const catName = cat.name;
    if (!groups[catName]) groups[catName] = [];
    const method = cat.method || 'extension';
    const filters = cat.filters || {};
    const whitelist = cat.whitelist || [];

    // 先添加白名单中的文件（只添加属于本分类白名单的文件）
    files.forEach(file => {
      // 只有当文件在本分类的白名单中，且没有被其他分类的白名单优先认领时，才添加
      if (whitelist.includes(file.path) && whitelistMap[file.path] === cat.name && !addedToCustomCategories.has(file.path)) {
        groups[catName].push({ ...file, isWhitelist: true });
        addedToCustomCategories.add(file.path);
      }
    });

    // 再按其他方法添加（只添加未被添加的文件）
    if (method === 'extension') {
      const extensions = filters.extensions || [];
      if (extensions.length > 0) {
        files.forEach(file => {
          // 只添加未被添加到任何自定义分类且不在任何白名单中的文件
          if (!file.isDirectory && extensions.includes(file.extension) && !addedToCustomCategories.has(file.path) && !(file.path in whitelistMap)) {
            groups[catName].push(file);
            addedToCustomCategories.add(file.path);
          }
        });
      }
    } else if (method === 'keyword') {
      const keywords = filters.keywords || [];
      if (keywords.length > 0) {
        files.forEach(file => {
          // 只添加未被添加到任何自定义分类且不在任何白名单中的文件
          if (!file.isDirectory && !addedToCustomCategories.has(file.path) && !(file.path in whitelistMap)) {
            const lowerName = file.name.toLowerCase();
            for (const kw of keywords) {
              if (kw && kw.length > 0 && lowerName.includes(kw.toLowerCase())) {
                groups[catName].push(file);
                addedToCustomCategories.add(file.path);
                break;
              }
            }
          }
        });
      }
    }
  });

  // 第三步：仅将未被添加到自定义分类的文件放入其原始文件夹分组
  files.forEach(file => {
    if (!addedToCustomCategories.has(file.path)) {
      const folderName = file.sourceFolderName;
      if (!groups[folderName]) groups[folderName] = [];
      groups[folderName].push(file);
    }
  });

  // 将文件夹分类追加到 categories 数组（用于文件网格，不出现在右侧分类树）
  categories.push(...folderCategories);

  renderCategories();
  renderFileGroups(groups);
  return groups;
}

function renderCategories() {
  const categoryList = document.getElementById('categoryList');
  // 只显示用户创建的分类
  const userCategories = categories.filter(c => c.isCustom);
  if (userCategories.length === 0) {
    categoryList.innerHTML = '<div class="empty-category">暂无分类</div>';
    return;
  }

  categoryList.innerHTML = userCategories.map((category, idx) => {
    // 使用原始 categories 数组中的索引（因为右侧分类树只用 user 分类）
    const index = categories.indexOf(category);
    const isExpanded = expandedCategory === index;
    const method = category.method || 'extension';
    const filters = category.filters || {};

    const extensions = filters.extensions || [];
    const extensionCheckboxes = commonExtensions.map(ext => `
      <label class="extension-checkbox">
        <input type="checkbox" ${extensions.includes(ext) ? 'checked' : ''}
               onchange="toggleExtension(${index}, '${ext}')" />
        <span>${ext}</span>
      </label>
    `).join('');

    const keywords = filters.keywords || [];
    const keywordTags = keywords.map((kw, ki) => `
      <span class="keyword-tag">
        ${escapeHtml(kw)}
        <button class="keyword-remove" onclick="removeKeyword(${index}, ${ki})">×</button>
      </span>
    `).join('');

    return `
      <div class="category-item" data-category-id="${category.id}"
           onclick="toggleCategoryExpand(${index})"
           oncontextmenu="${category.isCustom ? `showCategoryContextMenu(event,${index})` : 'return false'}">
        <span class="category-icon">${category.isCustom ? '🏷️' : '📂'}</span>
        <span class="category-name">${escapeHtml(category.name)}</span>
        <span class="expand-icon">${isExpanded ? '▼' : '▶'}</span>
        ${category.isCustom ? `<button class="remove-folder-btn" onclick="event.stopPropagation(); removeCategory(${index})" title="删除分类">×</button>` : ''}
      </div>
      ${isExpanded && category.isCustom ? `
        <div class="category-settings">
          <div class="settings-header">
            <span>设置筛选规则</span>
          </div>
          <div class="settings-content">
            <div class="method-selector">
              <button class="method-btn ${method === 'extension' ? 'active' : ''}"
                      onclick="setCategoryMethod(${index}, 'extension')">
                📄 文件格式
              </button>
              <button class="method-btn ${method === 'keyword' ? 'active' : ''}"
                      onclick="setCategoryMethod(${index}, 'keyword')">
                🔤 指定字节
              </button>
            </div>

            <div class="method-panel" id="methodPanel_extension_${index}" style="display:${method === 'extension' ? 'block' : 'none'}">
              <div class="filter-section">
                <label>文件格式:</label>
                <div class="extension-grid">${extensionCheckboxes}</div>
              </div>
            </div>

            <div class="method-panel" id="methodPanel_keyword_${index}" style="display:${method === 'keyword' ? 'block' : 'none'}">
              <div class="filter-section">
                <label>文件名包含以下关键词（不区分大小写）:</label>
                <div class="keyword-list" id="keywordList_${index}">
                  ${keywords.length > 0 ? keywordTags : '<span class="keyword-empty">暂无关键词</span>'}
                </div>
                <div class="keyword-input-row">
                  <input type="text" class="form-input keyword-input"
                         id="keywordInput_${index}"
                         placeholder="输入关键词后回车添加"
                         onkeydown="if(event.key==='Enter'){event.preventDefault();addKeyword(${index})}">
                  <button class="btn-add-keyword" onclick="addKeyword(${index})">添加</button>
                </div>
              </div>
            </div>

            <button class="save-filters-btn" onclick="saveCategoryFilters(${index})">保存设置</button>
          </div>
        </div>
      ` : ''}
    `;
  }).join('');
}

function toggleCategoryExpand(index) {
  // 如果点击已展开的分类，则折叠并清除高亮
  if (expandedCategory === index) {
    expandedCategory = null;
    renderCategories();
    // 清除所有高亮
    clearHighlight();
    return;
  }
  
  // 否则，展开选中的分类并高亮该分类的文件
  expandedCategory = index;
  renderCategories();
  
  // 高亮该分类的文件
  const category = categories[index];
  if (category && category.isCustom) {
    highlightFilesByCategory(category.name);
  }
}

function highlightFilesByCategory(categoryName) {
  // 清除之前的高亮
  clearHighlight();
  
  // 高亮所有属于该分类的文件
  const fileCards = document.querySelectorAll('.file-card');
  fileCards.forEach(card => {
    const categories = card.querySelector('.file-categories');
    if (categories && categories.textContent.includes(categoryName)) {
      card.classList.add('highlighted');
    }
  });
}

function clearHighlight() {
  // 清除所有文件的高亮
  const highlightedCards = document.querySelectorAll('.file-card.highlighted');
  highlightedCards.forEach(card => {
    card.classList.remove('highlighted');
  });
}

async function loadFilesByCategory(categoryName) {
  try {
    const response = await fetch(`/api/files-by-category?category=${encodeURIComponent(categoryName)}`);
    const data = await response.json();
    
    if (data.success) {
      // 更新文件网格，只显示该分类下的文件
      allFiles = data.files;
      document.getElementById('fileCount').textContent = `共 ${allFiles.length} 个文件`;
      
      // 重新渲染文件网格
      const groups = {};
      groups[categoryName] = allFiles;
      renderFileGroups(groups);
    } else {
      console.error('加载分类文件失败:', data.error);
      alert(data.error || '加载分类文件失败');
    }
  } catch (error) {
    console.error('Error loading category files:', error);
    alert('加载分类文件失败: ' + error.message);
  }
}

function setCategoryMethod(categoryIndex, method) {
  const category = categories[categoryIndex];
  category.method = method;
  if (!category.filters) category.filters = {};
  if (method === 'extension' && !category.filters.extensions) category.filters.extensions = [];
  if (method === 'keyword' && !category.filters.keywords) category.filters.keywords = [];
  renderCategories();
}

function toggleExtension(categoryIndex, extension) {
  const category = categories[categoryIndex];
  if (!category.filters) category.filters = { extensions: [] };
  if (!category.filters.extensions) category.filters.extensions = [];
  const idx = category.filters.extensions.indexOf(extension);
  if (idx > -1) category.filters.extensions.splice(idx, 1);
  else category.filters.extensions.push(extension);
}

function addKeyword(categoryIndex) {
  const input = document.getElementById(`keywordInput_${categoryIndex}`);
  if (!input) return;
  const kw = input.value.trim();
  if (!kw) return;
  const category = categories[categoryIndex];
  if (!category.filters) category.filters = { keywords: [] };
  if (!category.filters.keywords) category.filters.keywords = [];
  if (!category.filters.keywords.includes(kw)) category.filters.keywords.push(kw);
  input.value = '';
  const listEl = document.getElementById(`keywordList_${categoryIndex}`);
  if (listEl) {
    const tags = (category.filters.keywords || []).map((k, ki) => `
      <span class="keyword-tag">
        ${escapeHtml(k)}
        <button class="keyword-remove" onclick="removeKeyword(${categoryIndex}, ${ki})">×</button>
      </span>
    `).join('');
    listEl.innerHTML = tags.length > 0 ? tags : '<span class="keyword-empty">暂无关键词</span>';
  }
}

function removeKeyword(categoryIndex, keywordIndex) {
  const category = categories[categoryIndex];
  if (!category.filters || !category.filters.keywords) return;
  category.filters.keywords.splice(keywordIndex, 1);
  const listEl = document.getElementById(`keywordList_${categoryIndex}`);
  if (listEl) {
    const tags = (category.filters.keywords || []).map((k, ki) => `
      <span class="keyword-tag">
        ${escapeHtml(k)}
        <button class="keyword-remove" onclick="removeKeyword(${categoryIndex}, ${ki})">×</button>
      </span>
    `).join('');
    listEl.innerHTML = tags.length > 0 ? tags : '<span class="keyword-empty">暂无关键词</span>';
  }
}

async function saveCategoryFilters(categoryIndex) {
  const category = categories[categoryIndex];
  if (!category.isCustom) return;
  try {
    const response = await fetch('/api/categories/filters', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: category.name,
        method: category.method || 'extension',
        filters: category.filters || {}
      })
    });
    const data = await response.json();
    if (data.success) {
      await loadCategories();
      loadFiles();
      expandedCategory = null;
      renderCategories();
    } else {
      alert(data.error || '保存失败');
    }
  } catch (error) {
    console.error('Error saving filters:', error);
    alert('保存失败: ' + error.message);
  }
}

function renderFileGroups(groups) {
  const fileGrid = document.getElementById('fileGrid');
  fileGrid.innerHTML = '';
  
  // 先渲染自定义分类
  const customCategories = categories.filter(c => c.isCustom);
  customCategories.forEach(category => {
    const catName = category.name;
    const files = groups[catName] || [];
    if (files.length === 0) return;
    
    const groupSection = document.createElement('div');
    groupSection.className = 'file-group';
    
    const groupHeader = document.createElement('div');
    groupHeader.className = 'group-header';
    groupHeader.innerHTML = `
      <span class="group-icon">🏷️</span>
      <span class="group-name">${escapeHtml(catName)}</span>
      <span class="group-count">(${files.length} 个文件)</span>
    `;
    
    const groupContent = document.createElement('div');
    groupContent.className = 'group-content';
    files.forEach(file => groupContent.appendChild(createFileCard(file)));
    
    groupSection.appendChild(groupHeader);
    groupSection.appendChild(groupContent);
    fileGrid.appendChild(groupSection);
  });
  
  // 再渲染文件夹分类
  const folderCategories = categories.filter(c => !c.isCustom);
  folderCategories.forEach(category => {
    const folderName = category.name;
    const files = groups[folderName] || [];
    if (files.length === 0) return;
    
    const groupSection = document.createElement('div');
    groupSection.className = 'file-group';
    
    const groupHeader = document.createElement('div');
    groupHeader.className = 'group-header';
    groupHeader.innerHTML = `
      <span class="group-icon">📂</span>
      <span class="group-name">${escapeHtml(folderName)}</span>
      <span class="group-count">(${files.length} 个文件)</span>
    `;
    
    const groupContent = document.createElement('div');
    groupContent.className = 'group-content';
    files.forEach(file => groupContent.appendChild(createFileCard(file)));
    
    groupSection.appendChild(groupHeader);
    groupSection.appendChild(groupContent);
    fileGrid.appendChild(groupSection);
  });
}

async function addNewCategory() {
  const newCategoryName = prompt('请输入新分类名称:', '未命名分类');
  if (!newCategoryName) return;
  try {
    const response = await fetch('/api/categories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: newCategoryName })
    });
    const data = await response.json();
    if (data.success) {
      await loadCategories();
      loadFiles();
    } else {
      alert(data.error || '添加失败');
    }
  } catch (error) {
    console.error('Error adding category:', error);
    alert('添加失败: ' + error.message);
  }
}

async function removeCategory(index) {
  const category = categories[index];
  if (!category || !category.isCustom) return;
  if (!confirm(`确定要删除分类"${category.name}"吗？`)) return;
  try {
    const response = await fetch(`/api/categories/${index}`, { method: 'DELETE' });
    const data = await response.json();
    if (data.success) loadFiles();
    else alert(data.error || '删除失败');
  } catch (error) {
    console.error('Error removing category:', error);
    alert('删除失败: ' + error.message);
  }
}

function createFileCard(file) {
  const card = document.createElement('div');
  card.className = 'file-card' + (file.isWhitelist ? ' whitelist' : '');
  card.title = file.path + (file.isWhitelist ? ' (白名单)' : '');
  card.dataset.filePath = file.path;
  card.dataset.fileName = file.name;
  card.addEventListener('dblclick', () => openFile(file.path));
  card.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    handleContextSelection(file, e.ctrlKey || e.metaKey);
    showContextMenu(e);
  });
  card.addEventListener('click', (e) => {
    if (e.ctrlKey || e.metaKey) { toggleSelection(file); e.preventDefault(); }
  });
  
  // 检查当前文件是否已被选中
  const isSelected = selectedFiles.some(f => f.path === file.path);
  
  // 判断是否为图片文件
  const imageExtensions = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico'];
  const isImage = !file.isDirectory && imageExtensions.includes(file.extension.toLowerCase());
  
  let iconContent;
  if (isImage) {
    // 图片文件显示缩略图
    const thumbnailUrl = `/api/thumbnail?filePath=${encodeURIComponent(file.path)}`;
    iconContent = `<img class="file-thumbnail" src="${thumbnailUrl}" alt="${escapeHtml(file.name)}" loading="lazy" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';">`;
    iconContent += `<div class="file-icon ${getIconClass(file)}" style="display:none;">${getFileIcon(file)}</div>`;
  } else {
    // 非图片文件显示 emoji 图标
    iconContent = `<div class="file-icon ${getIconClass(file)}">${getFileIcon(file)}</div>`;
  }
  
  card.innerHTML = `
    <div class="select-circle">
      ${isSelected ? '✓' : ''}
    </div>
    ${iconContent}
    <div class="file-name">${escapeHtml(file.name)}${file.isWhitelist ? '<span style="color:#4caf50;font-size:0.7rem;margin-left:4px;">📌</span>' : ''}</div>
    <div class="file-size">${file.isDirectory ? '文件夹' : formatFileSize(file.size)}</div>
    <div class="file-source">📂 ${escapeHtml(file.sourceFolderName)}</div>
    <div class="file-categories">
      ${(file.categories && file.categories.length > 0) ? file.categories.map(cat => `<span class="category-tag">${escapeHtml(cat)}</span>`).join('') : '<span class="category-tag no-category">未分类</span>'}
    </div>
  `;
  
  // 添加选择圆圈的点击事件
  const selectCircle = card.querySelector('.select-circle');
  selectCircle.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleSelection(file);
  });
  
  return card;
}

function getFileIcon(file) {
  if (file.isDirectory) return '📁';
  const icons = {
    'docx':'📄','doc':'📄','txt':'📝','pdf':'📕',
    'xlsx':'📊','xls':'📊','pptx':'📈','ppt':'📈',
    'png':'🖼️','jpg':'🖼️','jpeg':'🖼️','gif':'🖼️','webp':'🖼️',
    'mp4':'🎬','mov':'🎬','zip':'📦','rar':'📦','7z':'📦',
    'html':'🌐','htm':'🌐','mp3':'🎵','wav':'🎵','flac':'🎵',
    'csv':'📊','json':'📋','xml':'📋','md':'📝',
  };
  return icons[file.extension] || '📄';
}

function getIconClass(file) {
  if (file.isDirectory) return 'icon-folder';
  const classes = {
    'docx':'icon-doc','doc':'icon-doc','txt':'icon-doc','pdf':'icon-pdf',
    'xlsx':'icon-doc','xls':'icon-doc','pptx':'icon-doc','ppt':'icon-doc',
    'png':'icon-image','jpg':'icon-image','jpeg':'icon-image',
    'gif':'icon-image','webp':'icon-image','mp4':'icon-video','mov':'icon-video',
    'zip':'icon-archive','rar':'icon-archive','7z':'icon-archive',
    'html':'icon-code','htm':'icon-code',
    'csv':'icon-data','json':'icon-data','xml':'icon-data','md':'icon-doc',
  };
  return classes[file.extension] || 'icon-other';
}

function formatFileSize(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024, sizes = ['B','KB','MB','GB'];
  return parseFloat((bytes / Math.pow(k, Math.floor(Math.log(bytes) / Math.log(k)))).toFixed(2)) + ' ' + sizes[Math.floor(Math.log(bytes) / Math.log(k))];
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function handleContextSelection(file, ctrlKey) {
  if (!selectedFiles.some(f => f.path === file.path)) {
    selectedFiles = ctrlKey ? [...selectedFiles, file] : [file];
  }
  updateSelectionUI();
}

function toggleSelection(file) {
  const idx = selectedFiles.findIndex(f => f.path === file.path);
  if (idx >= 0) selectedFiles.splice(idx, 1);
  else selectedFiles.push(file);
  updateSelectionUI();
}

function clearSelection() { selectedFiles = []; updateSelectionUI(); }

function updateSelectionUI() {
  document.querySelectorAll('.file-card').forEach(card => {
    const isSelected = selectedFiles.some(f => f.path === card.dataset.filePath);
    card.classList.toggle('selected', isSelected);
    const selectCircle = card.querySelector('.select-circle');
    if (selectCircle) {
      selectCircle.textContent = isSelected ? '✓' : '';
    }
  });
  const info = document.getElementById('selectionInfo');
  if (selectedFiles.length > 0) {
    info.style.display = 'block';
    info.textContent = `已选择 ${selectedFiles.length} 个文件`;
  } else {
    info.style.display = 'none';
  }
}

function showContextMenu(event) {
  closeContextMenu();
  const menu = document.createElement('div');
  menu.className = 'context-menu';
  menu.id = 'contextMenu';
  const count = selectedFiles.length;
  let html = `<div class="menu-header">已选择 ${count} 个文件</div>`;
  if (count === 1) html += '<div class="menu-item" onclick="openSimpleRename()">✏️ 重命名</div><div class="menu-divider"></div>';
  html += '<div class="menu-item" onclick="openPrefixRename()">🏷️ 添加前缀</div>';
  html += '<div class="menu-item" onclick="openSuffixRename()">🏷️ 添加后缀</div>';
  html += '<div class="menu-divider"></div>';
  html += '<div class="menu-item" onclick="openRegexRename()">🔄 正则替换</div>';
  html += '<div class="menu-item" onclick="openSequenceRename()">🔢 序列重命名</div>';
  html += '<div class="menu-divider"></div>';
  html += '<div class="menu-item" onclick="showMoveToCategoryDialog()">📁 移动到...</div>';
  html += '<div class="menu-divider"></div>';
  html += '<div class="menu-item" onclick="openFileFromMenu()">📂 打开文件</div>';
  menu.innerHTML = html;
  let x = event.clientX, y = event.clientY;
  document.body.appendChild(menu);
  const rect = menu.getBoundingClientRect();
  if (rect.right > window.innerWidth) x = window.innerWidth - rect.width - 10;
  if (rect.bottom > window.innerHeight) y = window.innerHeight - rect.height - 10;
  menu.style.left = x + 'px';
  menu.style.top = y + 'px';
  setTimeout(() => document.addEventListener('click', closeContextMenu, { once: true }), 0);
}

function closeContextMenu() {
  const existing = document.getElementById('contextMenu');
  if (existing) existing.remove();
}

async function openFile(filePath) {
  try {
    await fetch('/api/open-file', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filePath })
    });
  } catch (error) { console.error('Error opening file:', error); }
}

function openFileFromMenu() {
  closeContextMenu();
  if (selectedFiles.length > 0) openFile(selectedFiles[0].path);
}

function openSimpleRename() {
  closeContextMenu();
  const file = selectedFiles[0];
  const lastDot = file.name.lastIndexOf('.');
  const ext = lastDot !== -1 ? file.name.substring(lastDot) : '';
  const nameWithoutExt = lastDot !== -1 ? file.name.substring(0, lastDot) : file.name;
  currentRenameMode = 'simple';
  document.getElementById('modalTitle').textContent = '重命名文件';
  document.getElementById('modalBody').innerHTML = `
    <div class="rename-form">
      <div class="form-group"><label>当前文件名</label>
        <input type="text" class="form-input" value="${escapeHtml(file.name)}" disabled></div>
      <div class="form-group"><label>新文件名${ext ? ' (不含扩展名)' : ''}</label>
        <input type="text" class="form-input" id="renameInput" value="${escapeHtml(nameWithoutExt)}">
        ${ext ? `<span class="form-hint">扩展名 ${escapeHtml(ext)} 将自动保留</span>` : ''}</div>
    </div>`;
  showRenameModal();
  setTimeout(() => { const input = document.getElementById('renameInput'); input.focus(); input.select(); }, 100);
}

function openPrefixRename() {
  closeContextMenu();
  currentRenameMode = 'prefix';
  document.getElementById('modalTitle').textContent = `添加前缀 (${selectedFiles.length} 个文件)`;
  document.getElementById('modalBody').innerHTML = `
    <div class="rename-form">
      <div class="form-group"><label>前缀文本</label>
        <input type="text" class="form-input" id="prefixInput" placeholder="例如: IMG_" oninput="updatePrefixPreview()"></div>
      <div class="preview-section"><div class="preview-header">预览效果</div>
        <div class="preview-list" id="previewList"><p class="preview-hint">输入前缀后显示预览</p></div></div>
    </div>`;
  showRenameModal();
  setTimeout(() => document.getElementById('prefixInput').focus(), 100);
}

function updatePrefixPreview() {
  const prefix = document.getElementById('prefixInput').value;
  const list = document.getElementById('previewList');
  if (!prefix) { list.innerHTML = '<p class="preview-hint">输入前缀后显示预览</p>'; return; }
  list.innerHTML = selectedFiles.map(f => `
    <div class="preview-item">
      <span class="old-name">${escapeHtml(f.name)}</span>
      <span class="arrow">&rarr;</span>
      <span class="new-name">${escapeHtml(prefix + f.name)}</span>
    </div>`).join('');
}

function openSuffixRename() {
  closeContextMenu();
  currentRenameMode = 'suffix';
  document.getElementById('modalTitle').textContent = `添加后缀 (${selectedFiles.length} 个文件)`;
  document.getElementById('modalBody').innerHTML = `
    <div class="rename-form">
      <div class="form-group"><label>后缀文本（插入在扩展名之前）</label>
        <input type="text" class="form-input" id="suffixInput" placeholder="例如: _backup" oninput="updateSuffixPreview()"></div>
      <div class="preview-section"><div class="preview-header">预览效果</div>
        <div class="preview-list" id="previewList"><p class="preview-hint">输入后缀后显示预览</p></div></div>
    </div>`;
  showRenameModal();
  setTimeout(() => document.getElementById('suffixInput').focus(), 100);
}

function updateSuffixPreview() {
  const suffix = document.getElementById('suffixInput').value;
  const list = document.getElementById('previewList');
  if (!suffix) { list.innerHTML = '<p class="preview-hint">输入后缀后显示预览</p>'; return; }
  list.innerHTML = selectedFiles.map(f => {
    const lastDot = f.name.lastIndexOf('.');
    const ext = lastDot !== -1 ? f.name.substring(lastDot) : '';
    const base = lastDot !== -1 ? f.name.substring(0, lastDot) : f.name;
    return `<div class="preview-item">
      <span class="old-name">${escapeHtml(f.name)}</span>
      <span class="arrow">&rarr;</span>
      <span class="new-name">${escapeHtml(base + suffix + ext)}</span>
    </div>`;
  }).join('');
}

function openRegexRename() {
  closeContextMenu();
  currentRenameMode = 'regex';
  document.getElementById('modalTitle').textContent = `正则替换 (${selectedFiles.length} 个文件)`;
  document.getElementById('modalBody').innerHTML = `
    <div class="rename-form">
      <div class="form-group"><label>匹配模式 (正则表达式)</label>
        <input type="text" class="form-input" id="regexPattern" placeholder="例如: ^(\\d+)_" oninput="updateRegexPreview()"></div>
      <div class="form-group"><label>替换为</label>
        <input type="text" class="form-input" id="regexReplacement" placeholder="例如: photo_$1" oninput="updateRegexPreview()">
        <span class="form-hint">支持 $1, $2 等捕获组</span></div>
      <div class="preview-section"><div class="preview-header">预览效果</div>
        <div class="preview-list" id="previewList"><p class="preview-hint">输入匹配模式后显示预览</p></div></div>
    </div>`;
  showRenameModal();
  setTimeout(() => document.getElementById('regexPattern').focus(), 100);
}

function updateRegexPreview() {
  const pattern = document.getElementById('regexPattern').value;
  const replacement = document.getElementById('regexReplacement').value;
  const list = document.getElementById('previewList');
  if (!pattern) { list.innerHTML = '<p class="preview-hint">输入匹配模式后显示预览</p>'; return; }
  let regex;
  try { regex = new RegExp(pattern); }
  catch (e) { list.innerHTML = `<p class="preview-error">正则表达式错误: ${escapeHtml(e.message)}</p>`; return; }
  list.innerHTML = selectedFiles.map(f => {
    const newName = f.name.replace(regex, replacement);
    const changed = newName !== f.name;
    return `<div class="preview-item ${changed ? '' : 'unchanged'}">
      <span class="old-name">${escapeHtml(f.name)}</span>
      <span class="arrow">&rarr;</span>
      <span class="new-name ${changed ? '' : 'no-change'}">${escapeHtml(newName)}</span>
    </div>`;
  }).join('');
}

function openSequenceRename() {
  closeContextMenu();
  currentRenameMode = 'sequence';
  document.getElementById('modalTitle').textContent = `序列重命名 (${selectedFiles.length} 个文件)`;
  document.getElementById('modalBody').innerHTML = `
    <div class="rename-form">
      <div class="form-row">
        <div class="form-group flex-1"><label>命名模板</label>
          <input type="text" class="form-input" id="seqTemplate" value="file_{n}" oninput="updateSequencePreview()">
          <span class="form-hint">{n} = 序列号</span></div>
        <div class="form-group" style="width:100px;"><label>位数</label>
          <input type="number" class="form-input" id="seqPadding" value="3" min="1" max="10" oninput="updateSequencePreview()"></div>
      </div>
      <div class="preview-section"><div class="preview-header">预览效果</div>
        <div class="preview-list" id="previewList"></div></div>
    </div>`;
  showRenameModal();
  setTimeout(() => { const t = document.getElementById('seqTemplate'); t.focus(); t.select(); updateSequencePreview(); }, 100);
}

function updateSequencePreview() {
  const template = document.getElementById('seqTemplate').value || 'file_{n}';
  const padding = parseInt(document.getElementById('seqPadding').value) || 3;
  const list = document.getElementById('previewList');
  list.innerHTML = selectedFiles.map((f, i) => {
    const seqNum = String(i + 1).padStart(padding, '0');
    const baseName = template.replace(/\{n\}/g, seqNum);
    const lastDot = f.name.lastIndexOf('.');
    const ext = lastDot !== -1 ? f.name.substring(lastDot) : '';
    return `<div class="preview-item">
      <span class="old-name">${escapeHtml(f.name)}</span>
      <span class="arrow">&rarr;</span>
      <span class="new-name">${escapeHtml(baseName + ext)}</span>
    </div>`;
  }).join('');
}

function showRenameModal() { document.getElementById('renameModal').style.display = 'flex'; }
function closeRenameModal() { document.getElementById('renameModal').style.display = 'none'; currentRenameMode = null; }

document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && document.getElementById('renameModal').style.display === 'flex') {
    const active = document.activeElement;
    if (active && active.tagName === 'INPUT' && active.type !== 'number') confirmRename();
  }
  if (e.key === 'Escape') {
    if (document.getElementById('renameModal').style.display === 'flex') closeRenameModal();
    else if (document.getElementById('addFolderModal').style.display === 'flex') closeAddFolderModal();
  }
});

function computeOperations() {
  if (!selectedFiles.length) return null;
  if (currentRenameMode === 'simple') {
    const file = selectedFiles[0];
    const newName = document.getElementById('renameInput').value.trim();
    if (!newName) return null;
    const lastDot = file.name.lastIndexOf('.');
    const ext = lastDot !== -1 ? file.name.substring(lastDot) : '';
    return [{ oldPath: file.path, oldName: file.name, newName: ext ? newName + ext : newName }];
  }
  if (currentRenameMode === 'prefix') {
    const prefix = document.getElementById('prefixInput').value;
    if (!prefix) return null;
    return selectedFiles.map(f => ({ oldPath: f.path, oldName: f.name, newName: prefix + f.name }));
  }
  if (currentRenameMode === 'suffix') {
    const suffix = document.getElementById('suffixInput').value;
    if (!suffix) return null;
    return selectedFiles.map(f => {
      const lastDot = f.name.lastIndexOf('.');
      const ext = lastDot !== -1 ? f.name.substring(lastDot) : '';
      const base = lastDot !== -1 ? f.name.substring(0, lastDot) : f.name;
      return { oldPath: f.path, oldName: f.name, newName: base + suffix + ext };
    });
  }
  if (currentRenameMode === 'regex') {
    const pattern = document.getElementById('regexPattern').value;
    const replacement = document.getElementById('regexReplacement').value;
    if (!pattern) return null;
    try {
      const regex = new RegExp(pattern);
      return selectedFiles.map(f => ({ oldPath: f.path, oldName: f.name, newName: f.name.replace(regex, replacement) }));
    } catch (e) { alert('正则表达式错误: ' + e.message); return null; }
  }
  if (currentRenameMode === 'sequence') {
    const template = document.getElementById('seqTemplate').value || 'file_{n}';
    const padding = parseInt(document.getElementById('seqPadding').value) || 3;
    return selectedFiles.map((f, i) => {
      const seqNum = String(i + 1).padStart(padding, '0');
      const baseName = template.replace(/\{n\}/g, seqNum);
      const lastDot = f.name.lastIndexOf('.');
      const ext = lastDot !== -1 ? f.name.substring(lastDot) : '';
      return { oldPath: f.path, oldName: f.name, newName: baseName + ext };
    });
  }
  return null;
}

async function confirmRename() {
  const operations = computeOperations();
  if (!operations || operations.length === 0) { alert('请输入重命名内容'); return; }
  const actualOps = operations.filter(op => op.oldName !== op.newName);
  if (actualOps.length === 0) { alert('文件名没有变化'); return; }
  if (!confirm(`确认重命名 ${actualOps.length} 个文件？`)) return;
  try {
    const response = await fetch('/api/batch-rename', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operations: actualOps })
    });
    const data = await response.json();
    if (data.success) {
      const successCount = data.results.filter(r => r.success).length;
      const failCount = data.results.filter(r => !r.success).length;
      if (failCount > 0) {
        const errors = data.results.filter(r => !r.success).map(r => r.oldName + ': ' + r.error).join('\n');
        alert(`完成: ${successCount} 成功, ${failCount} 失败\n\n失败详情:\n${errors}`);
      }
      closeRenameModal();
      selectedFiles = [];
      loadFiles();
    } else { alert('重命名失败'); }
  } catch (error) { console.error('Error:', error); alert('重命名失败: ' + error.message); }
}

document.addEventListener('click', (e) => {
  if (isSelectingComplete) return; // 框选刚完成，不清除选择
  if (!e.ctrlKey && !e.metaKey &&
      !e.target.closest('.file-card') &&
      !e.target.closest('.context-menu') &&
      !e.target.closest('.modal-overlay') &&
      !e.target.closest('.sidebar')) { clearSelection(); }
});

// ── 分类右键菜单 ──
let activeCategoryContextIndex = null;

function showCategoryContextMenu(event, index) {
  event.preventDefault();
  event.stopPropagation();
  closeCategoryContextMenu();
  activeCategoryContextIndex = index;

  const category = categories[index];
  if (!category || !category.isCustom) return;

  const menu = document.createElement('div');
  menu.className = 'context-menu category-context-menu';
  menu.id = 'categoryContextMenu';
  menu.innerHTML = `
    <div class="menu-item" onclick="renameCategoryFromMenu(${index})">✏️ 重命名类别</div>
    <div class="menu-divider"></div>
    <div class="menu-item danger" onclick="deleteCategoryFromMenu(${index})">🗑️ 删除类别</div>
  `;

  let x = event.clientX;
  let y = event.clientY;
  document.body.appendChild(menu);
  const rect = menu.getBoundingClientRect();
  if (rect.right > window.innerWidth) x = window.innerWidth - rect.width - 10;
  if (rect.bottom > window.innerHeight) y = window.innerHeight - rect.height - 10;
  menu.style.left = x + 'px';
  menu.style.top = y + 'px';

  setTimeout(() => document.addEventListener('click', closeCategoryContextMenu, { once: true }), 0);
}

function closeCategoryContextMenu() {
  const existing = document.getElementById('categoryContextMenu');
  if (existing) existing.remove();
  activeCategoryContextIndex = null;
}

async function renameCategoryFromMenu(index) {
  closeCategoryContextMenu();
  const category = categories[index];
  if (!category) return;

  const newName = prompt('请输入新分类名称:', category.name);
  if (!newName || newName.trim() === category.name) return;

  try {
    const response = await fetch(`/api/categories/${index}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: newName.trim() })
    });
    const data = await response.json();
    if (data.success) {
      await loadCategories();
      loadFiles();
    } else {
      alert(data.error || '重命名失败');
    }
  } catch (error) {
    console.error('Error renaming category:', error);
    alert('重命名失败: ' + error.message);
  }
}

async function deleteCategoryFromMenu(index) {
  closeCategoryContextMenu();
  const category = categories[index];
  if (!category) return;

  if (!confirm(`确定要删除分类"${category.name}"吗？`)) return;

  try {
    const response = await fetch(`/api/categories/${index}`, { method: 'DELETE' });
    const data = await response.json();
    if (data.success) {
      loadFiles();
    } else {
      alert(data.error || '删除失败');
    }
  } catch (error) {
    console.error('Error deleting category:', error);
    alert('删除失败: ' + error.message);
  }
}

// ── 移动到类别功能 ──

function showMoveToCategoryDialog() {
  closeContextMenu();
  if (selectedFiles.length === 0) {
    alert('请先选择文件');
    return;
  }
  
  // 渲染类别列表
  const userCategories = categories.filter(c => c.isCustom);
  const listEl = document.getElementById('moveToCategoryList');
  
  if (userCategories.length === 0) {
    listEl.innerHTML = '<div class="empty-category">暂无分类，请先创建分类</div>';
  } else {
    listEl.innerHTML = userCategories.map((cat, idx) => `
      <div class="category-select-item" onclick="moveFilesToCategory('${escapeHtml(cat.name)}')">
        <span class="category-icon">🏷️</span>
        <span class="category-name">${escapeHtml(cat.name)}</span>
      </div>
    `).join('');
  }
  
  document.getElementById('moveToCategoryTitle').textContent = 
    `移动到类别 (${selectedFiles.length} 个文件)`;
  document.getElementById('moveToCategoryModal').style.display = 'flex';
}

function closeMoveToCategoryModal() {
  document.getElementById('moveToCategoryModal').style.display = 'none';
}

async function moveFilesToCategory(categoryName) {
  if (!categoryName) return;
  
  const filePaths = selectedFiles.map(f => f.path);
  
  try {
    const response = await fetch('/api/move-to-category', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filePaths: filePaths,
        categoryName: categoryName
      })
    });
    
    const data = await response.json();
    
    if (data.success) {
      closeMoveToCategoryModal();
      selectedFiles = [];
      await loadCategories();
      loadFiles();
      // 可选：显示成功提示
      // alert(data.message);
    } else {
      alert(data.error || '移动失败');
    }
  } catch (error) {
    console.error('Error moving files:', error);
    alert('移动失败: ' + error.message);
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  await loadCategories();
  await loadCommonExtensions();
  loadFolders();
  loadFiles();
  
  // 初始化框选功能
  initSelectionBox();
});

// 初始化框选功能
function initSelectionBox() {
  selectionBox = document.getElementById('selectionBox');
  mainContent = document.getElementById('mainContent');
  
  // 鼠标按下事件
  mainContent.addEventListener('mousedown', handleMouseDown);
  
  // 鼠标移动事件
  document.addEventListener('mousemove', handleMouseMove);
  
  // 鼠标松开事件
  document.addEventListener('mouseup', handleMouseUp);
}

// 处理搜索输入
function handleSearch() {
  const searchInput = document.getElementById('searchInput');
  const searchClear = document.getElementById('searchClear');
  const query = searchInput.value.trim().toLowerCase();
  
  // 显示/隐藏清除按钮
  if (query.length > 0) {
    searchClear.style.display = 'flex';
  } else {
    searchClear.style.display = 'none';
  }
  
  if (query.length === 0) {
    // 清空搜索，恢复正常显示
    renderFileGroups(getCurrentGroups());
    document.getElementById('fileCount').textContent = `共 ${allFiles.length} 个文件`;
    return;
  }
  
  // 搜索文件
  const matchedFiles = allFiles.filter(file => {
    return file.name.toLowerCase().includes(query);
  });
  
  // 渲染搜索结果
  renderSearchResults(matchedFiles, query);
}

// 渲染搜索结果
function renderSearchResults(matchedFiles, query) {
  const fileGrid = document.getElementById('fileGrid');
  const fileCount = document.getElementById('fileCount');
  
  // 更新文件计数
  fileCount.textContent = `找到 ${matchedFiles.length} 个匹配的文件`;
  
  // 清空网格
  fileGrid.innerHTML = '';
  
  // 创建搜索结果容器
  const searchSection = document.createElement('div');
  searchSection.className = 'file-group';
  
  // 创建搜索结果头部
  const searchHeader = document.createElement('div');
  searchHeader.className = 'search-results-header';
  searchHeader.innerHTML = `
    <span class="search-results-info">🔍 搜索 "${escapeHtml(query)}" 找到 ${matchedFiles.length} 个文件</span>
    <button class="clear-search-btn" id="showAllFilesBtn">显示全部文件</button>
  `;
  searchSection.appendChild(searchHeader);
  
  // 使用事件监听器而不是内联 onclick
  setTimeout(() => {
    const showAllBtn = document.getElementById('showAllFilesBtn');
    if (showAllBtn) {
      showAllBtn.addEventListener('click', clearSearch);
    }
  }, 0);
  
  // 文件网格内容
  const groupContent = document.createElement('div');
  groupContent.className = 'group-content';
  
  if (matchedFiles.length === 0) {
    groupContent.innerHTML = '<div class="empty-group">没有找到匹配的文件</div>';
  } else {
    matchedFiles.forEach(file => {
      groupContent.appendChild(createFileCard(file));
    });
  }
  
  searchSection.appendChild(groupContent);
  fileGrid.appendChild(searchSection);
}

// 清空搜索
function clearSearch() {
  const searchInput = document.getElementById('searchInput');
  const searchClear = document.getElementById('searchClear');
  
  searchInput.value = '';
  searchClear.style.display = 'none';
  
  // 恢复正常的文件显示
  document.getElementById('fileCount').textContent = `共 ${allFiles.length} 个文件`;
  renderFileGroups(getCurrentGroups());
}

// 获取当前分组（用于搜索后恢复显示）
function getCurrentGroups() {
  const groups = {};
  
  const persistentCustomCategories = customCategories.map((cat, index) => ({
    id: index,
    name: cat.name || cat,
    isCustom: true,
    isManual: true,
    isPersistent: true,
    method: cat.method || 'extension',
    filters: cat.filters || { extensions: [] },
    whitelist: cat.whitelist || []
  }));

  const existingCustomCategories = categories.filter(c => c.isCustom && c.isManual && !c.isPersistent);
  const existingCustomNames = existingCustomCategories.map(c => c.name);
  const newCustomCategories = persistentCustomCategories.filter(c => !existingCustomNames.includes(c.name));
  const allCustomCategories = [...existingCustomCategories, ...newCustomCategories];

  const whitelistMap = {};
  allCustomCategories.forEach(cat => {
    const whitelist = cat.whitelist || [];
    whitelist.forEach(filePath => {
      if (!(filePath in whitelistMap)) {
        whitelistMap[filePath] = cat.name;
      }
    });
  });

  const claimedPaths = new Set();
  
  Object.keys(whitelistMap).forEach(path => {
    claimedPaths.add(path);
  });

  allCustomCategories.forEach(cat => {
    const method = cat.method || 'extension';
    const filters = cat.filters || {};
    const whitelist = cat.whitelist || [];

    if (method === 'extension') {
      const extensions = filters.extensions || [];
      if (extensions.length > 0) {
        allFiles.forEach(file => {
          if (!file.isDirectory && extensions.includes(file.extension) && !claimedPaths.has(file.path)) {
            claimedPaths.add(file.path);
          }
        });
      }
    } else if (method === 'keyword') {
      const keywords = filters.keywords || [];
      if (keywords.length > 0) {
        allFiles.forEach(file => {
          if (!file.isDirectory && !claimedPaths.has(file.path)) {
            const lowerName = file.name.toLowerCase();
            for (const kw of keywords) {
              if (kw && kw.length > 0 && lowerName.includes(kw.toLowerCase())) {
                claimedPaths.add(file.path);
                break;
              }
            }
          }
        });
      }
    }
  });

  allFiles.forEach(file => {
    if (!claimedPaths.has(file.path)) {
      const folderName = file.sourceFolderName;
      if (!groups[folderName]) groups[folderName] = [];
      groups[folderName].push(file);
    }
  });

  allCustomCategories.forEach(cat => {
    const catName = cat.name;
    if (!groups[catName]) groups[catName] = [];
    const method = cat.method || 'extension';
    const filters = cat.filters || {};
    const whitelist = cat.whitelist || [];

    allFiles.forEach(file => {
      if (whitelist.includes(file.path) && whitelistMap[file.path] === cat.name) {
        groups[catName].push({ ...file, isWhitelist: true });
      }
    });

    if (method === 'extension') {
      const extensions = filters.extensions || [];
      if (extensions.length > 0) {
        allFiles.forEach(file => {
          if (!file.isDirectory && extensions.includes(file.extension) && !claimedPaths.has(file.path)) {
            groups[catName].push(file);
          }
        });
      }
    } else if (method === 'keyword') {
      const keywords = filters.keywords || [];
      if (keywords.length > 0) {
        allFiles.forEach(file => {
          if (!file.isDirectory && !claimedPaths.has(file.path)) {
            const lowerName = file.name.toLowerCase();
            for (const kw of keywords) {
              if (kw && kw.length > 0 && lowerName.includes(kw.toLowerCase())) {
                groups[catName].push(file);
                break;
              }
            }
          }
        });
      }
    }
  });
  
  return groups;
}

// 处理鼠标按下
function handleMouseDown(e) {
  // 只在主内容区域空白处开始框选
  if (e.target === mainContent || e.target === document.getElementById('fileGrid') || 
      e.target.closest('.file-grid') || e.target.closest('.main-content')) {
    // 检查点击的是否是文件卡片或其内部元素
    const fileCard = e.target.closest('.file-card');
    if (!fileCard) {
      // 如果不是点击文件卡片，则开始框选
      isSelecting = true;
      selectionStartX = e.clientX;
      selectionStartY = e.clientY;
      
      // 保存框选前的选择状态（用于追加模式）
      previousSelection = [...selectedFiles];
      tempSelectedPaths = new Set();
      
      // 显示并设置选择框初始位置
      selectionBox.style.display = 'block';
      selectionBox.style.left = selectionStartX + 'px';
      selectionBox.style.top = selectionStartY + 'px';
      selectionBox.style.width = '0px';
      selectionBox.style.height = '0px';
    }
  }
}

// 处理鼠标移动
function handleMouseMove(e) {
  if (!isSelecting) return;
  
  // 计算选择框的位置和尺寸
  const currentX = e.clientX;
  const currentY = e.clientY;
  
  const left = Math.min(selectionStartX, currentX);
  const top = Math.min(selectionStartY, currentY);
  const width = Math.abs(currentX - selectionStartX);
  const height = Math.abs(currentY - selectionStartY);
  
  // 更新选择框样式
  selectionBox.style.left = left + 'px';
  selectionBox.style.top = top + 'px';
  selectionBox.style.width = width + 'px';
  selectionBox.style.height = height + 'px';
  
  // 实时检查重叠并更新临时选择状态
  updateTempSelection(left, top, width, height);
}

// 处理鼠标松开
function handleMouseUp() {
  if (!isSelecting) return;
  
  // 隐藏选择框
  isSelecting = false;
  selectionBox.style.display = 'none';
  
  // 标记框选刚完成，防止全局点击清除选择
  isSelectingComplete = true;
  setTimeout(() => { isSelectingComplete = false; }, 100);
  
  // 最终确定选择状态（追加模式）
  finalizeSelection();
}

// 更新临时选择状态（实时显示，追加模式）
function updateTempSelection(boxLeft, boxTop, boxWidth, boxHeight) {
  const fileCards = document.querySelectorAll('.file-card');
  
  // 获取选择框的边界
  const boxRight = boxLeft + boxWidth;
  const boxBottom = boxTop + boxHeight;
  
  // 清空临时选择
  tempSelectedPaths = new Set();
  
  fileCards.forEach(card => {
    const rect = card.getBoundingClientRect();
    const cardLeft = rect.left;
    const cardTop = rect.top;
    const cardRight = rect.right;
    const cardBottom = rect.bottom;
    
    // 检查是否重叠
    const isOverlapping = !(cardRight < boxLeft || 
                          cardLeft > boxRight || 
                          cardBottom < boxTop || 
                          cardTop > boxBottom);
    
    const filePath = card.dataset.filePath;
    
    if (isOverlapping) {
      tempSelectedPaths.add(filePath);
    }
  });
  
  // 更新UI显示临时选择状态（基于之前的选择状态，追加模式）
  fileCards.forEach(card => {
    const filePath = card.dataset.filePath;
    const isInTempSelection = tempSelectedPaths.has(filePath);
    const wasSelectedBefore = previousSelection.some(f => f.path === filePath);
    
    // 追加模式：框选中的文件都显示为选中（保留之前的选择状态）
    const shouldBeSelected = isInTempSelection || wasSelectedBefore;
    card.classList.toggle('selected', shouldBeSelected);
    
    // 更新选择圆圈的显示
    const selectCircle = card.querySelector('.select-circle');
    if (selectCircle) {
      // 追加模式：框选中或之前选中的都显示对勾
      selectCircle.textContent = shouldBeSelected ? '✓' : '';
    }
  });
  
  // 更新选择信息显示（追加模式）
  const info = document.getElementById('selectionInfo');
  // 计算总选择数量：框选的 + 之前选择的 - 重复的
  const newFilesInSelection = [...tempSelectedPaths].filter(p => !previousSelection.some(f => f.path === p)).length;
  const displayCount = previousSelection.length + newFilesInSelection;
  
  if (displayCount > 0) {
    info.style.display = 'block';
    info.textContent = `已选择 ${displayCount} 个文件`;
  } else {
    info.style.display = 'none';
  }
}

// 最终确定选择状态（追加模式）
function finalizeSelection() {
  // 追加模式：保留之前的选择，添加新的框选文件
  tempSelectedPaths.forEach(filePath => {
    const fileObj = allFiles.find(f => f.path === filePath);
    if (fileObj) {
      // 避免重复添加
      const alreadyExists = selectedFiles.some(f => f.path === filePath);
      if (!alreadyExists) {
        selectedFiles.push(fileObj);
      }
    }
  });
  
  // 更新最终的UI状态
  updateSelectionUI();
}
