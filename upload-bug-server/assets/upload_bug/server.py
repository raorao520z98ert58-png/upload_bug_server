import os
import sys
import json
import subprocess
from http.server import HTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs

CONFIG_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'config.json')
DEFAULT_FOLDERS = [r'C:\Users\yanya\Desktop\回收站2号']
WATCHED_FOLDERS = []
CUSTOM_CATEGORIES = []

COMMON_EXTENSIONS = [
    'png', 'jpg', 'jpeg', 'gif', 'bmp', 'svg',
    'txt', 'md', 'html', 'css', 'js', 'json',
    'docx', 'doc', 'xlsx', 'xls', 'pptx', 'ppt',
    'pdf', 'zip', 'rar', '7z',
    'mp4', 'mp3', 'avi', 'mov', 'wav'
]

def load_config():
    """从配置文件加载文件夹列表和自定义分类"""
    global WATCHED_FOLDERS, CUSTOM_CATEGORIES
    if os.path.exists(CONFIG_FILE):
        try:
            with open(CONFIG_FILE, 'r', encoding='utf-8') as f:
                data = json.load(f)
                WATCHED_FOLDERS = data.get('folders', [])
                if not WATCHED_FOLDERS:
                    WATCHED_FOLDERS = DEFAULT_FOLDERS.copy()
                raw_cats = data.get('customCategories', [])
                if not isinstance(raw_cats, list):
                    raw_cats = []
                CUSTOM_CATEGORIES = []
                for cat in raw_cats:
                    if isinstance(cat, str):
                        # 旧格式：纯字符串 → 升级为 extension 方法
                        CUSTOM_CATEGORIES.append({
                            'name': cat,
                            'method': 'extension',
                            'filters': {'extensions': []},
                            'whitelist': []
                        })
                    elif isinstance(cat, dict):
                        method = cat.get('method')
                        if method not in ('extension', 'keyword'):
                            method = 'extension'
                        filters = cat.get('filters', {})
                        if method == 'extension' and 'extensions' not in filters:
                            filters = {'extensions': filters.get('extensions', [])}
                        elif method == 'keyword' and 'keywords' not in filters:
                            filters = {'keywords': filters.get('keywords', [])}
                        # 确保 whitelist 字段存在
                        whitelist = cat.get('whitelist', [])
                        if not isinstance(whitelist, list):
                            whitelist = []
                        CUSTOM_CATEGORIES.append({
                            'name': cat.get('name', '未命名'),
                            'method': method,
                            'filters': filters,
                            'whitelist': whitelist
                        })
                    else:
                        CUSTOM_CATEGORIES.append({
                            'name': str(cat),
                            'method': 'extension',
                            'filters': {'extensions': []},
                            'whitelist': []
                        })
        except Exception as e:
            print(f'加载配置失败: {e}, 使用默认配置')
            WATCHED_FOLDERS = DEFAULT_FOLDERS.copy()
            CUSTOM_CATEGORIES = []
    else:
        WATCHED_FOLDERS = DEFAULT_FOLDERS.copy()
        CUSTOM_CATEGORIES = []

def save_config():
    """保存文件夹列表和自定义分类到配置文件"""
    try:
        # 确保所有分类都有 whitelist 字段
        for cat in CUSTOM_CATEGORIES:
            if isinstance(cat, dict) and 'whitelist' not in cat:
                cat['whitelist'] = []
        with open(CONFIG_FILE, 'w', encoding='utf-8') as f:
            json.dump({
                'folders': WATCHED_FOLDERS,
                'customCategories': CUSTOM_CATEGORIES
            }, f, ensure_ascii=False, indent=2)
    except Exception as e:
        print(f'保存配置失败: {e}')


class FileBrowserHandler(BaseHTTPRequestHandler):

    def do_OPTIONS(self):
        self.send_response(200)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.end_headers()

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path

        if path == '/api/files':
            self.handle_get_files()
        elif path == '/api/files-by-category':
            self.handle_get_files_by_category()
        elif path == '/api/folders':
            self.handle_get_folders()
        elif path == '/api/categories':
            self.handle_get_categories()
        elif path == '/api/common-extensions':
            self.send_json(200, COMMON_EXTENSIONS)
        elif path.startswith('/api/thumbnail'):
            self.handle_thumbnail()
        elif path == '/':
            self.serve_static('index.html')
        else:
            self.serve_static(path.lstrip('/'))

    def do_POST(self):
        parsed = urlparse(self.path)
        path = parsed.path

        if path == '/api/open-file':
            self.handle_open_file()
        elif path == '/api/rename-file':
            self.handle_rename_file()
        elif path == '/api/batch-rename':
            self.handle_batch_rename()
        elif path == '/api/folders':
            self.handle_add_folder()
        elif path == '/api/categories':
            self.handle_add_category()
        elif path == '/api/categories/filters':
            self.handle_update_category_filters()
        elif path == '/api/move-to-category':
            self.handle_move_to_category()
        elif path == '/api/remove-from-whitelist':
            self.handle_remove_from_whitelist()
        else:
            self.send_error(404, 'Not found')

    def do_DELETE(self):
        parsed = urlparse(self.path)
        path = parsed.path

        if path.startswith('/api/folders/'):
            self.handle_remove_folder(path)
        elif path.startswith('/api/categories/'):
            self.handle_remove_category(path)
        else:
            self.send_error(404, 'Not found')

    def do_PATCH(self):
        parsed = urlparse(self.path)
        path = parsed.path

        if path.startswith('/api/categories/'):
            self.handle_rename_category(path)
        else:
            self.send_error(404, 'Not found')

    def handle_get_files(self):
        try:
            files = []
            for folder in WATCHED_FOLDERS:
                if not os.path.exists(folder):
                    continue
                for entry in os.scandir(folder):
                    stats = entry.stat()
                    ext = os.path.splitext(entry.name)[1].lower().lstrip('.')
                    
                    # 获取文件属于哪些分类
                    file_categories = self.get_file_categories(entry.path, entry.name, ext)
                    
                    files.append({
                        'name': entry.name,
                        'path': entry.path,
                        'isDirectory': entry.is_dir(),
                        'size': stats.st_size,
                        'extension': ext,
                        'lastModified': stats.st_mtime,
                        'sourceFolder': folder,
                        'sourceFolderName': os.path.basename(folder),
                        'categories': file_categories  # 添加分类信息
                    })

            self.send_json(200, files)
        except Exception as e:
            self.send_error(500, str(e))

    def handle_get_files_by_category(self):
        try:
            parsed = urlparse(self.path)
            query = parse_qs(parsed.query)
            category_name = query.get('category', [None])[0]
            
            if not category_name:
                self.send_json(200, {'success': False, 'error': '缺少分类名称参数'})
                return
            
            # 如果请求的是"未分类"，返回所有未分类的文件
            if category_name == '未分类':
                files = self.get_uncategorized_files()
                self.send_json(200, {'success': True, 'files': files})
                return
            
            # 查找请求的分类
            category = None
            for cat in CUSTOM_CATEGORIES:
                if isinstance(cat, dict) and cat.get('name') == category_name:
                    category = cat
                    break
            
            if not category:
                self.send_json(200, {'success': False, 'error': '分类不存在'})
                return
            
            # 获取该分类的文件（白名单 + 动态匹配）
            files = self.get_files_for_category(category)
            
            self.send_json(200, {'success': True, 'files': files})
        except Exception as e:
            self.send_error(500, str(e))
    
    def get_files_for_category(self, category):
        """获取属于某个分类的所有文件（白名单优先 + 动态匹配）"""
        files = []
        whitelist = category.get('whitelist', [])
        method = category.get('method', 'extension')
        filters = category.get('filters', {})
        
        for folder in WATCHED_FOLDERS:
            if not os.path.exists(folder):
                continue
            for entry in os.scandir(folder):
                if entry.is_dir():
                    continue
                
                ext = os.path.splitext(entry.name)[1].lower().lstrip('.')
                matched = False
                is_whitelist = False
                
                # 1. 优先检查白名单
                if entry.path in whitelist:
                    matched = True
                    is_whitelist = True
                else:
                    # 2. 动态匹配：检查是否符合该分类的过滤条件
                    if method == 'extension':
                        extensions = filters.get('extensions', [])
                        # 如果 extensions 为空，表示该分类接受所有文件（不推荐）
                        # 但通常 extensions 会有值
                        if ext in extensions:
                            matched = True
                    elif method == 'keyword':
                        keywords = filters.get('keywords', [])
                        for kw in keywords:
                            if kw and kw.lower() in entry.name.lower():
                                matched = True
                                break
                
                if matched:
                    stats = entry.stat()
                    files.append({
                        'name': entry.name,
                        'path': entry.path,
                        'isDirectory': entry.is_dir(),
                        'size': stats.st_size,
                        'extension': ext,
                        'lastModified': stats.st_mtime,
                        'sourceFolder': folder,
                        'sourceFolderName': os.path.basename(folder),
                        'isWhitelist': is_whitelist
                    })
        
        return files
    
    def get_file_categories(self, file_path, file_name, extension):
        """获取文件属于哪些分类（返回分类名称列表）"""
        categories = []
        
        for category in CUSTOM_CATEGORIES:
            if not isinstance(category, dict):
                continue
            
            cat_name = category.get('name', '')
            whitelist = category.get('whitelist', [])
            method = category.get('method', 'extension')
            filters = category.get('filters', {})
            
            matched = False
            
            # 1. 优先检查白名单
            if file_path in whitelist:
                matched = True
            else:
                # 2. 动态匹配
                if method == 'extension':
                    extensions = filters.get('extensions', [])
                    if extension in extensions:
                        matched = True
                elif method == 'keyword':
                    keywords = filters.get('keywords', [])
                    for kw in keywords:
                        if kw and kw.lower() in file_name.lower():
                            matched = True
                            break
            
            if matched:
                categories.append(cat_name)
        
        return categories
    
    def get_uncategorized_files(self):
        """获取所有未分类的文件"""
        all_files = []
        categorized_files = set()  # 记录所有已分类的文件路径
        
        # 1. 收集所有已分类的文件（白名单 + 动态匹配）
        for category in CUSTOM_CATEGORIES:
            if not isinstance(category, dict):
                continue
            
            whitelist = category.get('whitelist', [])
            method = category.get('method', 'extension')
            filters = category.get('filters', {})
            
            for folder in WATCHED_FOLDERS:
                if not os.path.exists(folder):
                    continue
                for entry in os.scandir(folder):
                    if entry.is_dir():
                        continue
                    
                    # 白名单中的文件
                    if entry.path in whitelist:
                        categorized_files.add(entry.path)
                        continue
                    
                    # 动态匹配的文件
                    ext = os.path.splitext(entry.name)[1].lower().lstrip('.')
                    matched = False
                    
                    if method == 'extension':
                        extensions = filters.get('extensions', [])
                        if ext in extensions:
                            matched = True
                    elif method == 'keyword':
                        keywords = filters.get('keywords', [])
                        for kw in keywords:
                            if kw and kw.lower() in entry.name.lower():
                                matched = True
                                break
                    
                    if matched:
                        categorized_files.add(entry.path)
        
        # 2. 收集所有文件，排除已分类的
        for folder in WATCHED_FOLDERS:
            if not os.path.exists(folder):
                continue
            for entry in os.scandir(folder):
                if entry.is_dir():
                    continue
                
                # 如果文件未分类，添加到结果
                if entry.path not in categorized_files:
                    ext = os.path.splitext(entry.name)[1].lower().lstrip('.')
                    stats = entry.stat()
                    all_files.append({
                        'name': entry.name,
                        'path': entry.path,
                        'isDirectory': entry.is_dir(),
                        'size': stats.st_size,
                        'extension': ext,
                        'lastModified': stats.st_mtime,
                        'sourceFolder': folder,
                        'sourceFolderName': os.path.basename(folder),
                        'isWhitelist': False
                    })
        
        return all_files

    def handle_get_folders(self):
        folders = []
        for i, folder in enumerate(WATCHED_FOLDERS):
            folders.append({
                'id': i,
                'path': folder,
                'name': os.path.basename(folder)
            })
        self.send_json(200, folders)

    def handle_add_folder(self):
        try:
            data = self.read_json_body()
            folder_path = data.get('folderPath')

            if not folder_path:
                self.send_json(200, {'success': False, 'error': '文件夹路径不能为空'})
                return

            if not os.path.exists(folder_path):
                self.send_json(200, {'success': False, 'error': '文件夹不存在'})
                return

            if not os.path.isdir(folder_path):
                self.send_json(200, {'success': False, 'error': '路径不是文件夹'})
                return

            if folder_path in WATCHED_FOLDERS:
                self.send_json(200, {'success': False, 'error': '文件夹已在监控列表中'})
                return

            WATCHED_FOLDERS.append(folder_path)
            save_config()
            new_index = len(WATCHED_FOLDERS) - 1

            self.send_json(200, {
                'success': True,
                'folder': {
                    'id': new_index,
                    'path': folder_path,
                    'name': os.path.basename(folder_path)
                }
            })
        except Exception as e:
            self.send_json(200, {'success': False, 'error': str(e)})

    def handle_remove_folder(self, path):
        try:
            parts = path.split('/')
            if len(parts) < 4:
                self.send_json(200, {'success': False, 'error': '无效的文件夹索引'})
                return

            try:
                index = int(parts[3])
            except ValueError:
                self.send_json(200, {'success': False, 'error': '无效的文件夹索引'})
                return

            if index < 0 or index >= len(WATCHED_FOLDERS):
                self.send_json(200, {'success': False, 'error': '无效的文件夹索引'})
                return

            if len(WATCHED_FOLDERS) == 1:
                self.send_json(200, {'success': False, 'error': '至少保留一个监控文件夹'})
                return

            removed_folder = WATCHED_FOLDERS.pop(index)
            save_config()

            self.send_json(200, {
                'success': True,
                'folder': {
                    'path': removed_folder,
                    'name': os.path.basename(removed_folder)
                }
            })
        except Exception as e:
            self.send_json(200, {'success': False, 'error': str(e)})

    def handle_get_categories(self):
        """获取自定义分类列表"""
        self.send_json(200, CUSTOM_CATEGORIES)

    def handle_add_category(self):
        """添加自定义分类"""
        try:
            data = self.read_json_body()
            category_name = data.get('name')

            if not category_name:
                self.send_json(200, {'success': False, 'error': '分类名称不能为空'})
                return

            for cat in CUSTOM_CATEGORIES:
                cat_name = cat.get('name') if isinstance(cat, dict) else cat
                if cat_name == category_name:
                    self.send_json(200, {'success': False, 'error': '分类已存在'})
                    return

            CUSTOM_CATEGORIES.append({
                'name': category_name,
                'method': 'extension',
                'filters': {
                    'extensions': []
                },
                'whitelist': []
            })
            save_config()

            self.send_json(200, {
                'success': True,
                'category': CUSTOM_CATEGORIES[-1]
            })
        except Exception as e:
            self.send_json(200, {'success': False, 'error': str(e)})

    def handle_remove_category(self, path):
        """删除自定义分类"""
        try:
            parts = path.split('/')
            if len(parts) < 4:
                self.send_json(200, {'success': False, 'error': '无效的分类索引'})
                return

            try:
                index = int(parts[3])
            except ValueError:
                self.send_json(200, {'success': False, 'error': '无效的分类索引'})
                return

            if index < 0 or index >= len(CUSTOM_CATEGORIES):
                self.send_json(200, {'success': False, 'error': '无效的分类索引'})
                return

            removed_category = CUSTOM_CATEGORIES.pop(index)
            save_config()

            category_name = removed_category.get('name') if isinstance(removed_category, dict) else removed_category
            self.send_json(200, {
                'success': True,
                'category': category_name
            })
        except Exception as e:
            self.send_json(200, {'success': False, 'error': str(e)})

    def handle_rename_category(self, path):
        """重命名分类"""
        try:
            parts = path.split('/')
            if len(parts) < 4:
                self.send_json(200, {'success': False, 'error': '无效的分类索引'})
                return

            try:
                index = int(parts[3])
            except ValueError:
                self.send_json(200, {'success': False, 'error': '无效的分类索引'})
                return

            if index < 0 or index >= len(CUSTOM_CATEGORIES):
                self.send_json(200, {'success': False, 'error': '无效的分类索引'})
                return

            data = self.read_json_body()
            new_name = data.get('name', '').strip()

            if not new_name:
                self.send_json(200, {'success': False, 'error': '分类名称不能为空'})
                return

            old_name = CUSTOM_CATEGORIES[index].get('name', '') if isinstance(CUSTOM_CATEGORIES[index], dict) else CUSTOM_CATEGORIES[index]

            # 检查重名冲突（排除自身）
            for i, cat in enumerate(CUSTOM_CATEGORIES):
                if i == index:
                    continue
                cat_name = cat.get('name') if isinstance(cat, dict) else cat
                if cat_name == new_name:
                    self.send_json(200, {'success': False, 'error': '该分类名称已存在'})
                    return

            if isinstance(CUSTOM_CATEGORIES[index], dict):
                CUSTOM_CATEGORIES[index]['name'] = new_name
            else:
                CUSTOM_CATEGORIES[index] = new_name

            save_config()

            self.send_json(200, {
                'success': True,
                'oldName': old_name,
                'newName': new_name
            })
        except Exception as e:
            self.send_json(200, {'success': False, 'error': str(e)})

    def handle_update_category_filters(self):
        """更新分类筛选规则"""
        try:
            data = self.read_json_body()
            category_name = data.get('name')
            method = data.get('method', 'extension')
            filters = data.get('filters', {})

            if not category_name:
                self.send_json(200, {'success': False, 'error': '分类名称不能为空'})
                return

            found = False
            for i, cat in enumerate(CUSTOM_CATEGORIES):
                cat_name = cat.get('name') if isinstance(cat, dict) else cat
                if cat_name == category_name:
                    CUSTOM_CATEGORIES[i]['method'] = method
                    CUSTOM_CATEGORIES[i]['filters'] = filters
                    found = True
                    break

            if not found:
                self.send_json(200, {'success': False, 'error': '分类不存在'})
                return

            save_config()

            self.send_json(200, {
                'success': True,
                'message': '筛选规则已更新'
            })
        except Exception as e:
            self.send_json(200, {'success': False, 'error': str(e)})

    def handle_move_to_category(self):
        """将文件移动到指定类别的白名单中"""
        try:
            data = self.read_json_body()
            file_paths = data.get('filePaths', [])
            target_category_name = data.get('categoryName')

            if not file_paths:
                self.send_json(200, {'success': False, 'error': '文件路径不能为空'})
                return

            if not target_category_name:
                self.send_json(200, {'success': False, 'error': '目标分类名称不能为空'})
                return

            # 验证文件路径是否在监控文件夹内
            for file_path in file_paths:
                if not self.path_in_target(file_path):
                    self.send_json(200, {'success': False, 'error': f'文件 {file_path} 不在允许范围内'})
                    return

            # 找到目标分类
            target_category = None
            target_index = -1
            for i, cat in enumerate(CUSTOM_CATEGORIES):
                if isinstance(cat, dict) and cat.get('name') == target_category_name:
                    target_category = cat
                    target_index = i
                    break

            if not target_category:
                self.send_json(200, {'success': False, 'error': '目标分类不存在'})
                return

            # 确保 whitelist 字段存在
            if 'whitelist' not in target_category:
                target_category['whitelist'] = []

            # 从所有其他分类的白名单中移除这些文件
            for cat in CUSTOM_CATEGORIES:
                if isinstance(cat, dict) and 'whitelist' in cat:
                    for file_path in file_paths:
                        if file_path in cat['whitelist']:
                            cat['whitelist'].remove(file_path)

            # 添加到目标分类的白名单
            for file_path in file_paths:
                if file_path not in target_category['whitelist']:
                    target_category['whitelist'].append(file_path)

            save_config()

            self.send_json(200, {
                'success': True,
                'message': f'已将 {len(file_paths)} 个文件移动到 "{target_category_name}"',
                'whitelist': target_category['whitelist']
            })
        except Exception as e:
            self.send_json(200, {'success': False, 'error': str(e)})

    def handle_remove_from_whitelist(self):
        """从分类的白名单中移除文件"""
        try:
            data = self.read_json_body()
            file_path = data.get('filePath')
            category_name = data.get('categoryName')

            if not file_path:
                self.send_json(200, {'success': False, 'error': '文件路径不能为空'})
                return

            if not category_name:
                self.send_json(200, {'success': False, 'error': '分类名称不能为空'})
                return

            # 找到目标分类
            target_category = None
            for cat in CUSTOM_CATEGORIES:
                if isinstance(cat, dict) and cat.get('name') == category_name:
                    target_category = cat
                    break

            if not target_category:
                self.send_json(200, {'success': False, 'error': '分类不存在'})
                return

            # 从白名单中移除
            if 'whitelist' in target_category and file_path in target_category['whitelist']:
                target_category['whitelist'].remove(file_path)
                save_config()
                self.send_json(200, {
                    'success': True,
                    'message': '已从白名单中移除'
                })
            else:
                self.send_json(200, {'success': False, 'error': '文件不在该分类的白名单中'})
        except Exception as e:
            self.send_json(200, {'success': False, 'error': str(e)})

    def handle_thumbnail(self):
        """生成并返回图片缩略图"""
        from urllib.parse import unquote
        parsed = urlparse(self.path)
        query = parse_qs(parsed.query)
        file_path_list = query.get('filePath', [])

        if not file_path_list:
            self.send_json(200, {'error': 'File path is required'})
            return

        file_path = unquote(file_path_list[0])

        # 安全检查：确保文件路径在监控的文件夹内
        norm_path = os.path.normpath(file_path)
        is_allowed = any(
            norm_path.startswith(os.path.normpath(folder))
            for folder in WATCHED_FOLDERS
        )

        if not is_allowed:
            self.send_error(403, 'Access denied')
            return

        if not os.path.exists(norm_path):
            self.send_error(404, 'File not found')
            return

        if os.path.isdir(norm_path):
            self.send_json(200, {'error': 'Cannot create thumbnail for directory'})
            return

        try:
            # 尝试使用 Pillow 生成缩略图
            from PIL import Image
            import io

            THUMBNAIL_SIZE = (120, 120)

            with Image.open(norm_path) as img:
                # 转换为 RGB（处理 RGBA/P/L 等模式）
                if img.mode in ('RGBA', 'P', 'LA', 'PA'):
                    background = Image.new('RGB', img.size, (255, 255, 255))
                    if img.mode == 'P':
                        img = img.convert('RGBA')
                    if img.mode in ('RGBA', 'LA', 'PA'):
                        background.paste(img, mask=img.split()[-1] if img.mode in ('RGBA', 'PA') else None)
                        img = background
                    else:
                        img = img.convert('RGB')
                elif img.mode != 'RGB':
                    img = img.convert('RGB')

                # 缩放（保持比例，覆盖填充）
                img.thumbnail(THUMBNAIL_SIZE, Image.Resampling.LANCZOS)

                # 创建正方形缩略图（居中裁剪）
                thumb = Image.new('RGB', THUMBNAIL_SIZE, (245, 245, 245))
                offset_x = (THUMBNAIL_SIZE[0] - img.width) // 2
                offset_y = (THUMBNAIL_SIZE[1] - img.height) // 2
                thumb.paste(img, (offset_x, offset_y))

                # 输出为 JPEG
                buf = io.BytesIO()
                thumb.save(buf, format='JPEG', quality=80, optimize=True)
                thumbnail_data = buf.getvalue()

            self.send_response(200)
            self.send_header('Content-Type', 'image/jpeg')
            self.send_header('Content-Length', str(len(thumbnail_data)))
            self.send_header('Cache-Control', 'public, max-age=3600')
            self.end_headers()
            self.wfile.write(thumbnail_data)

        except ImportError:
            # Pillow 不可用，直接返回原始图片
            self._serve_raw_image(norm_path)
        except Exception as e:
            print(f'Thumbnail error: {e}')
            # 回退：尝试直接返回原图
            self._serve_raw_image(norm_path)

    def _serve_raw_image(self, file_path):
        """直接返回原始图片文件（Pillow 不可用时的回退方案）"""
        ext = os.path.splitext(file_path)[1].lower()
        content_types = {
            '.png': 'image/png',
            '.jpg': 'image/jpeg',
            '.jpeg': 'image/jpeg',
            '.gif': 'image/gif',
            '.webp': 'image/webp',
            '.bmp': 'image/bmp',
        }
        content_type = content_types.get(ext, 'image/jpeg')

        try:
            with open(file_path, 'rb') as f:
                data = f.read()
            self.send_response(200)
            self.send_header('Content-Type', content_type)
            self.send_header('Content-Length', str(len(data)))
            self.send_header('Cache-Control', 'public, max-age=3600')
            self.end_headers()
            self.wfile.write(data)
        except Exception as e:
            self.send_error(500, str(e))

    def handle_open_file(self):
        try:
            data = self.read_json_body()
            file_path = data.get('filePath')

            if not file_path:
                self.send_error(400, 'File path is required')
                return

            subprocess.Popen(['start', '', file_path], shell=True)
            self.send_json(200, {'success': True})
        except Exception as e:
            self.send_error(500, str(e))

    def handle_rename_file(self):
        try:
            data = self.read_json_body()
            old_path = data.get('oldPath')
            new_name = data.get('newName')

            if not old_path or not new_name:
                self.send_error(400, 'Old path and new name are required')
                return

            new_path = os.path.join(os.path.dirname(old_path), new_name)

            if not self.path_in_target(new_path):
                self.send_json(200, {'success': False, 'error': '目标路径不在允许范围内'})
                return

            os.rename(old_path, new_path)
            self.send_json(200, {'success': True})
        except Exception as e:
            self.send_json(200, {'success': False, 'error': str(e)})

    def handle_batch_rename(self):
        try:
            data = self.read_json_body()
            operations = data.get('operations', [])

            if not operations:
                self.send_json(200, {'success': False, 'error': '没有提供操作'})
                return

            results = []
            for op in operations:
                old_path = op.get('oldPath')
                new_name = op.get('newName')
                old_name = op.get('oldName', '')

                try:
                    if not self.path_in_target(old_path):
                        results.append({
                            'oldName': old_name,
                            'newName': new_name,
                            'success': False,
                            'error': '源路径不在允许范围内'
                        })
                        continue

                    new_path = os.path.join(os.path.dirname(old_path), new_name)

                    if not self.path_in_target(new_path):
                        results.append({
                            'oldName': old_name,
                            'newName': new_name,
                            'success': False,
                            'error': '目标路径不在允许范围内'
                        })
                        continue

                    if os.path.normpath(old_path) == os.path.normpath(new_path):
                        results.append({
                            'oldName': old_name,
                            'newName': new_name,
                            'success': True
                        })
                        continue

                    if os.path.exists(new_path):
                        results.append({
                            'oldName': old_name,
                            'newName': new_name,
                            'success': False,
                            'error': '目标文件名已存在'
                        })
                        continue

                    os.rename(old_path, new_path)
                    results.append({
                        'oldName': old_name,
                        'newName': new_name,
                        'success': True
                    })
                except Exception as e:
                    results.append({
                        'oldName': old_name,
                        'newName': new_name,
                        'success': False,
                        'error': str(e)
                    })

            self.send_json(200, {'success': True, 'results': results})
        except Exception as e:
            self.send_json(200, {'success': False, 'error': str(e)})

    def path_in_target(self, file_path):
        norm = os.path.normpath(file_path)
        for folder in WATCHED_FOLDERS:
            target_norm = os.path.normpath(folder)
            if norm.startswith(target_norm):
                return True
        return False

    def read_json_body(self):
        content_length = int(self.headers['Content-Length'])
        body = self.rfile.read(content_length).decode('utf-8')
        return json.loads(body)

    def send_json(self, code, data):
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Access-Control-Allow-Origin', '*')
        self.end_headers()
        self.wfile.write(json.dumps(data, ensure_ascii=False).encode('utf-8'))

    def serve_static(self, filename):
        static_folder = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'public')
        file_path = os.path.join(static_folder, filename)

        if not os.path.exists(file_path):
            self.send_error(404, 'File not found')
            return

        try:
            with open(file_path, 'rb') as f:
                content = f.read()

            self.send_response(200)

            if filename.endswith('.html'):
                self.send_header('Content-Type', 'text/html; charset=utf-8')
            elif filename.endswith('.css'):
                self.send_header('Content-Type', 'text/css; charset=utf-8')
            elif filename.endswith('.js'):
                self.send_header('Content-Type', 'application/javascript; charset=utf-8')
            else:
                self.send_header('Content-Type', 'application/octet-stream')

            self.end_headers()
            self.wfile.write(content)
        except Exception as e:
            self.send_error(500, str(e))

    def log_message(self, format, *args):
        pass


def main():
    load_config()
    port = 3000
    server = HTTPServer(('localhost', port), FileBrowserHandler)
    print(f'Server running at http://localhost:{port}')
    print(f'Watched folders: {WATCHED_FOLDERS}')
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\nServer stopped.')
        server.server_close()


if __name__ == '__main__':
    main()
