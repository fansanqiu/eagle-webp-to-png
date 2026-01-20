/**
 * Eagle Format Converter - 全能格式转换插件
 * 基于 ffmpeg 核心，支持图片、视频、音频格式转换
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const https = require('https');
const { exec, spawn } = require('child_process');
const WebP = require('node-webpmux');

// ===================================
// FFmpeg 管理模块
// ===================================

const FFmpegManager = (function () {
    // FFmpeg 下载源配置
    const FFMPEG_SOURCES = {
        darwin: {
            arm64: 'https://ffmpeg.martin-riedl.de/redirect/latest/macos/arm64/release/ffmpeg.zip',
            x64: 'https://ffmpeg.martin-riedl.de/redirect/latest/macos/amd64/release/ffmpeg.zip'
        },
        win32: {
            x64: 'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip'
        }
    };

    let pluginPath = null;

    function init(p) {
        pluginPath = p;
    }

    function getBinDir() {
        if (!pluginPath) {
            throw new Error('FFmpeg 模块未初始化');
        }
        return path.join(pluginPath, 'bin');
    }

    function getFFmpegPath() {
        const binDir = getBinDir();
        const isWindows = process.platform === 'win32';
        return path.join(binDir, isWindows ? 'ffmpeg.exe' : 'ffmpeg');
    }

    function getFFprobePath() {
        const binDir = getBinDir();
        const isWindows = process.platform === 'win32';
        return path.join(binDir, isWindows ? 'ffprobe.exe' : 'ffprobe');
    }

    function isInstalled() {
        try {
            return fs.existsSync(getFFmpegPath());
        } catch {
            return false;
        }
    }

    function getDownloadUrl() {
        const platform = process.platform;
        const arch = process.arch;
        const platformSources = FFMPEG_SOURCES[platform];
        if (!platformSources) throw new Error(`不支持的平台: ${platform}`);
        const url = platformSources[arch];
        if (!url) throw new Error(`不支持的架构: ${platform}/${arch}`);
        return url;
    }

    function downloadFile(url, destPath, onProgress) {
        return new Promise((resolve, reject) => {
            const file = fs.createWriteStream(destPath);
            const request = (currentUrl) => {
                const urlObj = new URL(currentUrl);
                const options = {
                    hostname: urlObj.hostname,
                    port: urlObj.port || 443,
                    path: urlObj.pathname + urlObj.search,
                    method: 'GET',
                    headers: {
                        'User-Agent': 'Eagle-Format-Converter/2.0'
                    }
                };

                https.get(options, (response) => {
                    if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
                        // 处理相对或绝对 URL 重定向
                        const redirectUrl = new URL(response.headers.location, currentUrl).href;
                        request(redirectUrl);
                        return;
                    }
                    if (response.statusCode !== 200) {
                        file.close();
                        fs.unlink(destPath, () => { });
                        reject(new Error(`下载失败: HTTP ${response.statusCode}`));
                        return;
                    }
                    const totalSize = parseInt(response.headers['content-length'], 10);
                    let downloadedSize = 0;
                    response.on('data', (chunk) => {
                        downloadedSize += chunk.length;
                        if (onProgress && totalSize) onProgress(downloadedSize, totalSize);
                    });
                    response.pipe(file);
                    file.on('finish', () => { file.close(); resolve(); });
                    file.on('error', (err) => { fs.unlink(destPath, () => { }); reject(err); });
                }).on('error', (err) => { fs.unlink(destPath, () => { }); reject(err); });
            };
            request(url);
        });
    }

    function extractZip(zipPath, destDir) {
        return new Promise((resolve, reject) => {
            const isWindows = process.platform === 'win32';
            if (!fs.existsSync(destDir)) fs.mkdirSync(destDir, { recursive: true });
            const command = isWindows
                ? `powershell -command "Expand-Archive -Path '${zipPath}' -DestinationPath '${destDir}' -Force"`
                : `unzip -o "${zipPath}" -d "${destDir}"`;
            exec(command, (error) => {
                if (error) reject(new Error(`解压失败: ${error.message}`));
                else resolve();
            });
        });
    }

    function organizeFiles(binDir) {
        const isWindows = process.platform === 'win32';
        const ffmpegName = isWindows ? 'ffmpeg.exe' : 'ffmpeg';
        const ffprobeName = isWindows ? 'ffprobe.exe' : 'ffprobe';

        function findFile(dir, filename) {
            const files = fs.readdirSync(dir);
            for (const file of files) {
                const fullPath = path.join(dir, file);
                const stat = fs.statSync(fullPath);
                if (stat.isDirectory()) {
                    const found = findFile(fullPath, filename);
                    if (found) return found;
                } else if (file === filename) {
                    return fullPath;
                }
            }
            return null;
        }

        const ffmpegSrc = findFile(binDir, ffmpegName);
        if (ffmpegSrc) {
            const ffmpegDest = path.join(binDir, ffmpegName);
            if (ffmpegSrc !== ffmpegDest) fs.copyFileSync(ffmpegSrc, ffmpegDest);
            if (!isWindows) fs.chmodSync(ffmpegDest, 0o755);
        }

        const ffprobeSrc = findFile(binDir, ffprobeName);
        if (ffprobeSrc) {
            const ffprobeDest = path.join(binDir, ffprobeName);
            if (ffprobeSrc !== ffprobeDest) fs.copyFileSync(ffprobeSrc, ffprobeDest);
            if (!isWindows) fs.chmodSync(ffprobeDest, 0o755);
        }

        // 清理子目录
        const entries = fs.readdirSync(binDir);
        for (const entry of entries) {
            const fullPath = path.join(binDir, entry);
            const stat = fs.statSync(fullPath);
            if (stat.isDirectory()) {
                fs.rmSync(fullPath, { recursive: true, force: true });
            } else if (!entry.startsWith('ffmpeg') && !entry.startsWith('ffprobe')) {
                fs.unlinkSync(fullPath);
            }
        }
    }

    async function install(onProgress) {
        const binDir = getBinDir();
        const url = getDownloadUrl();
        const zipPath = path.join(binDir, 'ffmpeg.zip');

        if (!fs.existsSync(binDir)) fs.mkdirSync(binDir, { recursive: true });

        try {
            if (onProgress) onProgress('download', 0, '开始下载 ffmpeg...');
            await downloadFile(url, zipPath, (downloaded, total) => {
                const percent = Math.round((downloaded / total) * 100);
                const mb = (downloaded / 1024 / 1024).toFixed(1);
                const totalMb = (total / 1024 / 1024).toFixed(1);
                if (onProgress) onProgress('download', percent, `下载中: ${mb}/${totalMb} MB`);
            });

            if (onProgress) onProgress('extract', 0, '正在解压...');
            await extractZip(zipPath, binDir);

            if (onProgress) onProgress('extract', 50, '正在整理文件...');
            organizeFiles(binDir);

            fs.unlinkSync(zipPath);
            if (onProgress) onProgress('complete', 100, 'ffmpeg 安装完成');
            return true;
        } catch (error) {
            if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
            throw error;
        }
    }

    return { init, isInstalled, install, getFFmpegPath, getFFprobePath };
})();

// ===================================
// 格式转换模块
// ===================================

const Converter = (function () {
    const FORMAT_CONFIG = {
        image: {
            extensions: ['webp', 'png', 'jpg', 'jpeg', 'gif', 'bmp', 'tiff', 'tif', 'ico'],
            targets: ['png', 'jpg', 'webp', 'gif', 'bmp', 'tiff'],
            defaultQuality: 90
        },
        video: {
            extensions: ['mp4', 'webm', 'mov', 'avi', 'mkv', 'flv', 'wmv'],
            targets: ['mp4', 'webm', 'mov', 'avi', 'mkv'],
            defaultQuality: 23
        },
        audio: {
            extensions: ['mp3', 'wav', 'aac', 'flac', 'ogg', 'm4a'],
            targets: ['mp3', 'wav', 'aac', 'flac', 'ogg'],
            defaultQuality: 192
        }
    };

    function detectFileType(ext) {
        ext = ext.toLowerCase().replace(/^\./, '');
        for (const [type, config] of Object.entries(FORMAT_CONFIG)) {
            if (config.extensions.includes(ext)) return type;
        }
        return null;
    }

    function getAvailableTargets(ext) {
        const type = detectFileType(ext);
        if (!type) return [];
        ext = ext.toLowerCase().replace(/^\./, '');
        return FORMAT_CONFIG[type].targets.filter(t => t !== ext);
    }

    function runFFmpeg(args, onProgress) {
        return new Promise((resolve, reject) => {
            const ffmpegPath = FFmpegManager.getFFmpegPath();
            const proc = spawn(ffmpegPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
            let stderr = '';
            let duration = 0;

            proc.stderr.on('data', (data) => {
                stderr += data.toString();
                const durationMatch = stderr.match(/Duration: (\d+):(\d+):(\d+)/);
                if (durationMatch && duration === 0) {
                    const [_, h, m, s] = durationMatch;
                    duration = parseInt(h) * 3600 + parseInt(m) * 60 + parseInt(s);
                }
                const timeMatch = data.toString().match(/time=(\d+):(\d+):(\d+)/);
                if (timeMatch && duration > 0 && onProgress) {
                    const [_, h, m, s] = timeMatch;
                    const current = parseInt(h) * 3600 + parseInt(m) * 60 + parseInt(s);
                    onProgress(Math.min(100, Math.round((current / duration) * 100)));
                }
            });

            proc.on('close', (code) => {
                if (code === 0) resolve();
                else reject(new Error(`ffmpeg 退出码: ${code}\n${stderr}`));
            });
            proc.on('error', reject);
        });
    }

    async function convertFile(options) {
        const { inputPath, outputPath, targetFormat, quality, onProgress } = options;
        const inputExt = path.extname(inputPath).toLowerCase().replace('.', '');
        const fileType = detectFileType(inputExt);
        if (!fileType) throw new Error(`不支持的文件格式: ${inputExt}`);

        const args = ['-y', '-i', inputPath];

        switch (fileType) {
            case 'image':
                if (targetFormat === 'jpg' || targetFormat === 'jpeg') {
                    args.push('-q:v', String(Math.round((100 - (quality || 90)) / 3.5)));
                } else if (targetFormat === 'webp') {
                    args.push('-quality', String(quality || 90));
                }
                args.push(outputPath);
                break;
            case 'video':
                const crf = quality || FORMAT_CONFIG.video.defaultQuality;
                if (targetFormat === 'webm') {
                    args.push('-c:v', 'libvpx-vp9', '-crf', String(crf), '-b:v', '0');
                } else if (targetFormat === 'mp4') {
                    args.push('-c:v', 'libx264', '-crf', String(crf), '-preset', 'medium');
                } else {
                    args.push('-crf', String(crf));
                }
                args.push('-c:a', 'copy', outputPath);
                break;
            case 'audio':
                const bitrate = quality || FORMAT_CONFIG.audio.defaultQuality;
                args.push('-b:a', `${bitrate}k`, outputPath);
                break;
        }
        await runFFmpeg(args, onProgress);
    }

    async function extractFrames(options) {
        const { inputPath, outputDir, baseName, fps, onProgress } = options;
        if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });
        const outputPattern = path.join(outputDir, `${baseName}_frame_%04d.png`);
        const args = ['-y', '-i', inputPath];
        if (fps) args.push('-vf', `fps=${fps}`);
        args.push(outputPattern);
        await runFFmpeg(args, onProgress);

        return fs.readdirSync(outputDir)
            .filter(f => f.startsWith(`${baseName}_frame_`) && f.endsWith('.png'))
            .sort()
            .map(f => path.join(outputDir, f));
    }

    return { detectFileType, getAvailableTargets, convertFile, extractFrames, FORMAT_CONFIG };
})();

// ===================================
// 全局状态
// ===================================

let selectedItems = [];
let currentSourceFormat = '';
let isConverting = false;

// ===================================
// Eagle 插件生命周期
// ===================================

eagle.onPluginCreate(async (plugin) => {
    console.log('Eagle Format Converter 已创建');
    console.log('插件路径:', plugin.path);

    FFmpegManager.init(plugin.path);

    if (!FFmpegManager.isInstalled()) {
        await installFFmpeg();
    }

    await initUI();
});

eagle.onPluginRun(() => {
    console.log('插件运行');
});

// ===================================
// FFmpeg 安装
// ===================================

async function installFFmpeg() {
    const overlay = document.getElementById('downloadOverlay');
    const statusEl = document.getElementById('downloadStatus');
    const progressEl = document.getElementById('downloadProgress');

    overlay.classList.add('active');

    try {
        await FFmpegManager.install((stage, progress, message) => {
            statusEl.textContent = message;
            progressEl.style.width = `${progress}%`;
        });
        overlay.classList.remove('active');
    } catch (error) {
        console.error('FFmpeg 安装失败:', error);
        statusEl.textContent = `安装失败: ${error.message}`;
        showStatus(`FFmpeg 安装失败: ${error.message}`, 'error');
    }
}

// ===================================
// UI 初始化
// ===================================

async function initUI() {
    try {
        selectedItems = await eagle.item.getSelected();

        if (!selectedItems || selectedItems.length === 0) {
            showStatus('请先在 Eagle 中选择文件', 'warning');
            document.getElementById('convertBtn').disabled = true;
            return;
        }

        renderFileList();
        detectSourceFormat();
        setupEventListeners();
    } catch (error) {
        console.error('初始化失败:', error);
        showStatus(`初始化失败: ${error.message}`, 'error');
    }
}

function renderFileList() {
    const listEl = document.getElementById('fileList');

    if (selectedItems.length === 0) {
        listEl.innerHTML = '<div class="file-item"><div class="file-icon">!</div><div class="file-info"><div class="file-name">未选择文件</div></div></div>';
        return;
    }

    listEl.innerHTML = selectedItems.map(item => {
        const ext = (item.ext || '').toUpperCase();
        const fileType = Converter.detectFileType(item.ext);
        const typeIcon = fileType === 'image' ? '🖼️' : fileType === 'video' ? '🎬' : fileType === 'audio' ? '🎵' : '📄';

        return `
            <div class="file-item">
                <div class="file-icon">${ext || typeIcon}</div>
                <div class="file-info">
                    <div class="file-name">${item.name}</div>
                    <div class="file-meta">${formatFileSize(item.size)} · ${ext || '未知格式'}</div>
                </div>
            </div>
        `;
    }).join('');
}

function formatFileSize(bytes) {
    if (!bytes) return '未知大小';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / 1024 / 1024).toFixed(1) + ' MB';
}

function detectSourceFormat() {
    const extensions = [...new Set(selectedItems.map(item => (item.ext || '').toLowerCase()))];
    const sourceSelect = document.getElementById('sourceFormat');

    if (extensions.length === 0) {
        sourceSelect.innerHTML = '<option>未知格式</option>';
        return;
    }

    if (extensions.length > 1) {
        sourceSelect.innerHTML = '<option>多种格式</option>';
        currentSourceFormat = extensions[0];
    } else {
        currentSourceFormat = extensions[0];
        sourceSelect.innerHTML = `<option>${currentSourceFormat.toUpperCase()}</option>`;
    }

    updateTargetFormats();

    const fileType = Converter.detectFileType(currentSourceFormat);
    const extractOptions = document.getElementById('extractOptions');

    if (fileType === 'image' && ['gif', 'webp'].includes(currentSourceFormat)) {
        extractOptions.classList.add('active');
    } else if (fileType === 'video') {
        extractOptions.classList.add('active');
    } else {
        extractOptions.classList.remove('active');
    }
}

function updateTargetFormats() {
    const targetSelect = document.getElementById('targetFormat');
    const availableTargets = Converter.getAvailableTargets(currentSourceFormat);

    if (availableTargets.length === 0) {
        targetSelect.innerHTML = '<option value="">不支持转换</option>';
        document.getElementById('convertBtn').disabled = true;
        return;
    }

    targetSelect.innerHTML = '<option value="">请选择目标格式...</option>' +
        availableTargets.map(format => `<option value="${format}">${format.toUpperCase()}</option>`).join('');

    document.getElementById('convertBtn').disabled = true;
}

function setupEventListeners() {
    document.getElementById('targetFormat').addEventListener('change', (e) => {
        document.getElementById('convertBtn').disabled = e.target.value === '';
    });

    document.getElementById('qualitySlider').addEventListener('input', (e) => {
        document.getElementById('qualityValue').textContent = `${e.target.value}%`;
    });

    document.getElementById('extractFrames').addEventListener('change', (e) => {
        if (e.target.checked) {
            const targetSelect = document.getElementById('targetFormat');
            targetSelect.innerHTML = '<option value="png" selected>PNG (序列帧)</option>';
            document.getElementById('convertBtn').disabled = false;
        } else {
            updateTargetFormats();
        }
    });

    document.getElementById('convertBtn').addEventListener('click', startConversion);
}

// ===================================
// 转换逻辑
// ===================================

async function startConversion() {
    if (isConverting) return;
    isConverting = true;

    const targetFormat = document.getElementById('targetFormat').value;
    const quality = parseInt(document.getElementById('qualitySlider').value, 10);
    const extractFramesChecked = document.getElementById('extractFrames').checked;

    const progressSection = document.getElementById('progressSection');
    const progressBar = document.getElementById('progressBar');
    const progressText = document.getElementById('progressText');
    const convertBtn = document.getElementById('convertBtn');

    progressSection.classList.add('active');
    convertBtn.disabled = true;
    convertBtn.textContent = '转换中...';

    let successCount = 0;
    let totalOutput = 0;

    try {
        for (let i = 0; i < selectedItems.length; i++) {
            const item = selectedItems[i];
            const percent = Math.round((i / selectedItems.length) * 100);

            progressBar.style.width = `${percent}%`;
            progressText.textContent = `处理中 (${i + 1}/${selectedItems.length}): ${item.name}`;

            try {
                if (extractFramesChecked) {
                    const frameCount = await extractFramesFromItem(item, (p) => {
                        progressBar.style.width = `${percent + (p / selectedItems.length)}%`;
                    });
                    totalOutput += frameCount;
                } else {
                    await convertItem(item, targetFormat, quality, (p) => {
                        progressBar.style.width = `${percent + (p / selectedItems.length)}%`;
                    });
                    totalOutput++;
                }
                successCount++;
            } catch (error) {
                console.error(`转换失败: ${item.name}`, error);
            }
        }

        progressBar.style.width = '100%';

        if (successCount > 0) {
            const msg = extractFramesChecked
                ? `成功提取 ${successCount} 个文件，共 ${totalOutput} 帧`
                : `成功转换 ${successCount} 个文件为 ${targetFormat.toUpperCase()}`;
            showStatus(msg, 'success');
            progressText.textContent = '转换完成！';
        } else {
            showStatus('转换失败，请查看控制台日志', 'error');
            progressText.textContent = '转换失败';
        }
    } catch (error) {
        console.error('转换过程出错:', error);
        showStatus(`错误: ${error.message}`, 'error');
    }

    isConverting = false;
    convertBtn.disabled = false;
    convertBtn.textContent = '开始转换';
}

async function convertItem(item, targetFormat, quality, onProgress) {
    const inputPath = item.filePath;
    const baseName = item.name.replace(/\.[^.]+$/, '');
    const tempDir = path.join(os.tmpdir(), 'eagle-converter');

    if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });

    const outputPath = path.join(tempDir, `${baseName}.${targetFormat}`);

    await Converter.convertFile({ inputPath, outputPath, targetFormat, quality, onProgress });

    const outputBuffer = fs.readFileSync(outputPath);
    const base64 = outputBuffer.toString('base64');

    await eagle.item.addFromBase64(base64, {
        name: baseName,
        ext: targetFormat,
        tags: item.tags || [],
        annotation: `从 ${item.name} 转换`
    });

    fs.unlinkSync(outputPath);
}

async function extractFramesFromItem(item, onProgress) {
    const inputPath = item.filePath;
    const baseName = item.name.replace(/\.[^.]+$/, '');
    const ext = (item.ext || '').toLowerCase();

    // 对于 WebP，使用 node-webpmux（专门处理动画 WebP）
    if (ext === 'webp') {
        return await extractFramesUsingWebpmux(item, baseName);
    }

    // 对于 GIF，使用 ImageDecoder
    if (ext === 'gif') {
        return await extractFramesUsingImageDecoder(item, baseName);
    }

    // 其他格式使用 ffmpeg
    const tempDir = path.join(os.tmpdir(), 'eagle-converter', `${Date.now()}`);

    const framePaths = await Converter.extractFrames({
        inputPath,
        outputDir: tempDir,
        baseName,
        fps: null,
        onProgress
    });

    for (let i = 0; i < framePaths.length; i++) {
        const framePath = framePaths[i];
        const frameBuffer = fs.readFileSync(framePath);
        const base64 = frameBuffer.toString('base64');
        const frameName = `${baseName}_frame_${String(i + 1).padStart(4, '0')}`;

        await eagle.item.addFromBase64(base64, {
            name: frameName,
            ext: 'png',
            tags: item.tags || [],
            annotation: `从 ${item.name} 提取的第 ${i + 1} 帧`
        });
    }

    fs.rmSync(tempDir, { recursive: true, force: true });
    return framePaths.length;
}

/**
 * 使用 node-webpmux 提取动画 WebP 帧
 */
async function extractFramesUsingWebpmux(item, baseName) {
    console.log(`使用 node-webpmux 提取 WebP 帧: ${item.name}`);

    // 使用 Buffer 加载（避免 node-webpmux 的浏览器检测问题）
    const fileBuffer = fs.readFileSync(item.filePath);

    const image = new WebP.Image();
    await image.load(fileBuffer);

    // 检查是否为动画
    if (!image.hasAnim) {
        console.log('静态 WebP，作为单帧处理');
        // 静态 WebP，直接转换为 PNG
        const pngBuffer = await webpBufferToPng(fileBuffer);
        const base64 = pngBuffer.toString('base64');

        await eagle.item.addFromBase64(base64, {
            name: `${baseName}_frame_0001`,
            ext: 'png',
            tags: item.tags || [],
            annotation: `从 ${item.name} 转换`
        });
        return 1;
    }

    // 动画 WebP，提取所有帧
    console.log(`动画 WebP，共 ${image.frames.length} 帧`);

    // 使用 demuxToBuffers 获取帧 Buffer 数组
    const frameBuffers = await image.demuxToBuffers();
    console.log(`成功提取 ${frameBuffers.length} 个帧缓冲区`);

    for (let i = 0; i < frameBuffers.length; i++) {
        const frameBuffer = frameBuffers[i];

        // 将 WebP 帧转换为 PNG
        const pngBuffer = await webpBufferToPng(frameBuffer);
        const base64 = pngBuffer.toString('base64');

        const frameName = `${baseName}_frame_${String(i + 1).padStart(4, '0')}`;

        await eagle.item.addFromBase64(base64, {
            name: frameName,
            ext: 'png',
            tags: item.tags || [],
            annotation: `从 ${item.name} 提取的第 ${i + 1} 帧`
        });
    }

    return frameBuffers.length;
}

/**
 * 将 WebP 文件转换为 PNG Buffer（使用 Canvas）
 */
async function webpToPng(filePath) {
    const fileBuffer = fs.readFileSync(filePath);
    return await webpBufferToPng(fileBuffer);
}

/**
 * 将 WebP Buffer 转换为 PNG Buffer
 */
async function webpBufferToPng(webpBuffer) {
    return new Promise((resolve, reject) => {
        const blob = new Blob([webpBuffer], { type: 'image/webp' });
        const url = URL.createObjectURL(blob);
        const img = new Image();

        img.onload = async () => {
            URL.revokeObjectURL(url);

            const canvas = new OffscreenCanvas(img.naturalWidth, img.naturalHeight);
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0);

            const pngBlob = await canvas.convertToBlob({ type: 'image/png' });
            const arrayBuffer = await pngBlob.arrayBuffer();
            resolve(Buffer.from(arrayBuffer));
        };

        img.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error('WebP 解码失败'));
        };

        img.src = url;
    });
}

/**
 * 使用 ImageDecoder API 提取 GIF 帧
 */
async function extractFramesUsingImageDecoder(item, baseName) {
    const fileBuffer = fs.readFileSync(item.filePath);
    const arrayBuffer = fileBuffer.buffer.slice(
        fileBuffer.byteOffset,
        fileBuffer.byteOffset + fileBuffer.byteLength
    );

    // 获取图像尺寸
    const { width, height } = await getImageDimensions(arrayBuffer, item.ext);

    // 提取帧
    const frames = await extractFramesFromBuffer(arrayBuffer, width, height, item.ext);
    console.log(`使用 ImageDecoder 提取到 ${frames.length} 帧`);

    // 保存每一帧到 Eagle
    for (let i = 0; i < frames.length; i++) {
        const frameData = frames[i];
        const pngBlob = await imageDataToPNGBlob(frameData.imageData, width, height);
        const arrayBuf = await pngBlob.arrayBuffer();
        const base64String = arrayBufferToBase64(arrayBuf);

        const frameName = `${baseName}_frame_${String(i + 1).padStart(4, '0')}`;

        await eagle.item.addFromBase64(base64String, {
            name: frameName,
            ext: 'png',
            tags: item.tags || [],
            annotation: `从 ${item.name} 提取的第 ${i + 1} 帧`
        });
    }

    return frames.length;
}

async function getImageDimensions(arrayBuffer, ext) {
    return new Promise((resolve, reject) => {
        const mimeType = ext === 'gif' ? 'image/gif' : 'image/webp';
        const blob = new Blob([arrayBuffer], { type: mimeType });
        const url = URL.createObjectURL(blob);
        const img = new Image();

        img.onload = () => {
            URL.revokeObjectURL(url);
            resolve({ width: img.naturalWidth, height: img.naturalHeight });
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error('无法读取图像尺寸'));
        };
        img.src = url;
    });
}

async function extractFramesFromBuffer(arrayBuffer, width, height, ext) {
    const mimeType = ext === 'gif' ? 'image/gif' : 'image/webp';

    // 检查是否支持 ImageDecoder API
    if ('ImageDecoder' in window) {
        try {
            const decoder = new ImageDecoder({
                type: mimeType,
                data: arrayBuffer
            });

            await decoder.decode();
            const frameCount = decoder.tracks.selectedTrack.frameCount;
            const frames = [];

            for (let i = 0; i < frameCount; i++) {
                const result = await decoder.decode({ frameIndex: i });
                const canvas = new OffscreenCanvas(width, height);
                const ctx = canvas.getContext('2d');
                ctx.drawImage(result.image, 0, 0);

                const imageData = ctx.getImageData(0, 0, width, height);
                frames.push({
                    imageData,
                    duration: result.image.duration || 100
                });

                result.image.close();
            }

            decoder.close();
            return frames;
        } catch (error) {
            console.warn('ImageDecoder 失败，使用回退方案:', error);
        }
    }

    // 回退方案：将整个图像作为单帧
    const blob = new Blob([arrayBuffer], { type: mimeType });
    const bitmap = await createImageBitmap(blob);

    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);

    const imageData = ctx.getImageData(0, 0, width, height);

    return [{
        imageData,
        duration: 100
    }];
}

async function imageDataToPNGBlob(imageData, width, height) {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    ctx.putImageData(imageData, 0, 0);
    return await canvas.convertToBlob({ type: 'image/png' });
}

function arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
}

function showStatus(message, type) {
    const statusEl = document.getElementById('statusMessage');
    statusEl.textContent = message;
    statusEl.className = `status-message ${type}`;
}
