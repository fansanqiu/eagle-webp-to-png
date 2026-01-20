# Eagle Format Converter

[English](#english) | [中文](#中文)

---

<a name="english"></a>
## English

### Description

A powerful Eagle plugin for **universal media format conversion**, powered by ffmpeg. Convert images, videos, and audio files between various formats directly within Eagle.

### Features

- 🎨 **Image Conversion** - WebP ↔ PNG ↔ JPG ↔ GIF ↔ BMP ↔ TIFF
- 🎬 **Video Conversion** - MP4 ↔ WebM ↔ MOV ↔ AVI ↔ MKV
- 🎵 **Audio Conversion** - MP3 ↔ WAV ↔ AAC ↔ FLAC ↔ OGG
- 🖼️ **Frame Extraction** - Extract PNG frames from animations/videos
- ⚡ **Auto Setup** - ffmpeg downloads automatically on first use
- 💾 **Keep Original** - Original files are always preserved

### Installation

1. Download the plugin folder
2. Open Eagle application
3. Go to **Plugin** → **Developer Options** → **Import Plugin**
4. Select the plugin folder
5. The plugin will appear in your Plugin menu

### Usage

1. Select one or more files in Eagle
2. Click **Plugin** → **Eagle Format Converter**
3. Choose target format and settings
4. Click **Convert**
5. Converted files are saved to Eagle

### System Requirements

- Eagle 3.0 or higher
- Windows 10+ / macOS 10.15+
- Internet connection (for first-time ffmpeg download)

---

<a name="中文"></a>
## 中文

### 简介

一个强大的 Eagle 插件，用于**全能媒体格式转换**，基于 ffmpeg 驱动。在 Eagle 中直接转换图片、视频和音频文件。

### 功能特性

- 🎨 **图片转换** - WebP ↔ PNG ↔ JPG ↔ GIF ↔ BMP ↔ TIFF
- 🎬 **视频转换** - MP4 ↔ WebM ↔ MOV ↔ AVI ↔ MKV
- 🎵 **音频转换** - MP3 ↔ WAV ↔ AAC ↔ FLAC ↔ OGG
- 🖼️ **帧提取** - 从动图/视频中提取 PNG 序列帧
- ⚡ **自动配置** - 首次使用自动下载 ffmpeg
- 💾 **保留原图** - 原始文件不会被删除

### 安装方法

1. 下载插件文件夹
2. 打开 Eagle 应用
3. 前往 **插件** → **开发者选项** → **导入插件**
4. 选择插件文件夹
5. 插件将出现在插件菜单中

### 使用方法

1. 在 Eagle 中选择一个或多个文件
2. 点击 **插件** → **Eagle Format Converter**
3. 选择目标格式和设置
4. 点击 **转换**
5. 转换后的文件已保存到 Eagle

### 系统要求

- Eagle 3.0 或更高版本
- Windows 10+ / macOS 10.15+
- 网络连接（首次下载 ffmpeg 时需要）

---

## Development

```bash
# Clone the repository
git clone https://github.com/fansanqiu/eagle-webp-to-png.git
```

### Project Structure

```
eagle-format-converter/
├── manifest.json       # Plugin configuration
├── logo.png           # Plugin icon (128x128)
├── index.html         # Plugin UI
├── js/
│   └── plugin.js      # Main logic
├── css/
│   └── app.css        # Styles
├── docs/
│   └── PRD.md         # Product requirements
└── README.md          # This file
```

## License

MIT License
