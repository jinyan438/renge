package com.renge.agentlab;

import android.content.Context;
import android.content.res.AssetManager;
import android.util.AtomicFile;
import android.util.Base64;
import android.util.JsonReader;
import android.util.JsonToken;
import android.util.JsonWriter;
import android.webkit.WebStorage;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.yaml.snakeyaml.Yaml;
import org.yaml.snakeyaml.LoaderOptions;
import org.yaml.snakeyaml.constructor.SafeConstructor;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.BufferedWriter;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.io.OutputStreamWriter;
import java.io.StringWriter;
import java.io.Writer;
import java.math.BigDecimal;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.net.URL;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Arrays;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import java.util.zip.CRC32;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class LocalWebServer {
    public interface RequestLifecycleListener {
        void onGenerationRequestStarted();
        void onGenerationRequestFinished();
    }

    private static final RequestLifecycleListener NO_OP_REQUEST_LIFECYCLE_LISTENER = new RequestLifecycleListener() {
        @Override
        public void onGenerationRequestStarted() {
        }

        @Override
        public void onGenerationRequestFinished() {
        }
    };
    private static final int PREFERRED_PORT = 5191;
    private static final String PI_KERNEL_ID = "@earendil-works/pi-coding-agent@0.87.1";
    private static final long MAX_COMPLETE_BACKUP_ARCHIVE_BYTES = 2L * 1024L * 1024L * 1024L - 1L;
    private static final long MAX_COMPLETE_BACKUP_EXTRACTED_BYTES = 8L * 1024L * 1024L * 1024L;
    private static final String COMPLETE_BACKUP_MANIFEST_FILE = "backup.json";
    private static final String COMPLETE_BACKUP_ASSET_PREFIX = "renge-backup-asset:";
    private static final String[] COMPLETE_BACKUP_MANAGED_ROOTS = new String[]{
            ".pi", "extensions", "generated-images", "session-images", "skills", "tavern-files", "tavern-script-assets"
    };
    private final Context context;
    private final ExecutorService executor = Executors.newCachedThreadPool();
    private final File appDataFile;
    private final File appDataBackupFile;
    private final File appDataAssetsDirectory;
    private final File appDataAssetsBackupDirectory;
    private final File appDataManagedBackupDirectory;
    private final Map<String, PiSessionState> piSessions = new ConcurrentHashMap<>();
    private final Map<String, HttpURLConnection> activePiRuns = new ConcurrentHashMap<>();
    private final RequestLifecycleListener requestLifecycleListener;

    private ServerSocket serverSocket;
    private Thread acceptThread;
    private volatile boolean running;

    public LocalWebServer(Context context) {
        this(context, NO_OP_REQUEST_LIFECYCLE_LISTENER);
    }

    public LocalWebServer(Context context, RequestLifecycleListener requestLifecycleListener) {
        this.context = context.getApplicationContext();
        this.requestLifecycleListener = requestLifecycleListener == null
                ? NO_OP_REQUEST_LIFECYCLE_LISTENER
                : requestLifecycleListener;
        this.appDataFile = new File(this.context.getFilesDir(), "app-data.json");
        this.appDataBackupFile = new File(this.context.getFilesDir(), "app-data.previous.json");
        this.appDataAssetsDirectory = new File(this.context.getFilesDir(), "app-data-assets");
        this.appDataAssetsBackupDirectory = new File(this.context.getFilesDir(), "app-data-assets.previous");
        this.appDataManagedBackupDirectory = new File(this.context.getFilesDir(), "app-data-managed.previous");
    }

    public String start() throws IOException {
        try {
            serverSocket = createServerSocket(PREFERRED_PORT);
        } catch (IOException ignored) {
            serverSocket = createServerSocket(0);
        }
        running = true;
        acceptThread = new Thread(this::acceptLoop, "renge-local-server");
        acceptThread.start();
        return "http://127.0.0.1:" + serverSocket.getLocalPort() + "/";
    }

    private ServerSocket createServerSocket(int port) throws IOException {
        ServerSocket socket = new ServerSocket();
        socket.setReuseAddress(true);
        socket.bind(new InetSocketAddress(InetAddress.getByName("127.0.0.1"), port), 50);
        return socket;
    }

    public void stop() {
        running = false;
        if (serverSocket != null) {
            try {
                serverSocket.close();
            } catch (IOException ignored) {
            }
        }
        executor.shutdownNow();
    }

    private void acceptLoop() {
        while (running) {
            try {
                Socket socket = serverSocket.accept();
                executor.execute(() -> handleSocket(socket));
            } catch (IOException ignored) {
                if (running) {
                    stop();
                }
            }
        }
    }

    private void handleSocket(Socket socket) {
        boolean generationRequest = false;
        try (Socket closeableSocket = socket) {
            OutputStream rawOutput = closeableSocket.getOutputStream();
            TrackingOutputStream output = new TrackingOutputStream(rawOutput);
            try {
                closeableSocket.setSoTimeout(30000);
                BufferedInputStream input = new BufferedInputStream(closeableSocket.getInputStream());
                Request request = readRequestHeaders(input);
                if (request == null) return;

                generationRequest = isGenerationRequest(request);
                if (generationRequest) requestLifecycleListener.onGenerationRequestStarted();

                String requestHost = request.headers.getOrDefault("host", "")
                        .toLowerCase(Locale.US)
                        .replaceFirst(":\\d+$", "");
                if ("preview.localhost".equals(requestHost) && (request.path.startsWith("/api/") || request.path.startsWith("/user/files/") || isTavernStorageModule(request.path))) {
                    sendJson(output, 404, jsonError("Not found"));
                    output.flush();
                    return;
                }
                if ("/api/app-data/import-complete".equals(request.path)) {
                    closeableSocket.setSoTimeout(120000);
                    handleCompleteBackupImport(request, input, output);
                    output.flush();
                    return;
                }

                request = request.withBody(readRequestBody(input, request.contentLength));
                if (generationRequest) {
                    closeableSocket.setSoTimeout(0);
                    closeableSocket.setTcpNoDelay(true);
                    closeableSocket.setKeepAlive(true);
                }
                if ("/html-preview-image".equals(request.path)) {
                    serveHtmlPreviewImage(request, output);
                } else if (isTavernStorageModule(request.path)) {
                    sendAsset(output, "tavern-storage-compat.js");
                } else if (request.path.startsWith("/user/files/")) {
                    serveTavernFile(request, output);
                } else if (request.path.startsWith("/api/")) {
                    handleApi(request, output);
                } else {
                    serveStatic(request.path, output);
                }
                output.flush();
            } catch (SocketTimeoutException ignored) {
            } catch (Exception error) {
                if (!output.hasWritten()) {
                    try {
                        sendJson(rawOutput, 500, jsonError(error.getMessage()));
                        rawOutput.flush();
                    } catch (IOException ignored) {
                    }
                }
            }
        } catch (IOException ignored) {
        } finally {
            if (generationRequest) requestLifecycleListener.onGenerationRequestFinished();
        }
    }

    private boolean isGenerationRequest(Request request) {
        if (!"POST".equals(request.method)) return false;
        return "/api/chat/completions".equals(request.path)
                || "/api/pi/chat".equals(request.path)
                || "/api/backends/chat-completions/generate".equals(request.path)
                || "/api/pocket/tts".equals(request.path);
    }

    private Request readRequestHeaders(BufferedInputStream input) throws IOException {
        ByteArrayOutputStream headerBytes = new ByteArrayOutputStream();
        int matched = 0;
        int value;
        while ((value = input.read()) != -1) {
            headerBytes.write(value);
            if ((matched == 0 && value == '\r')
                    || (matched == 1 && value == '\n')
                    || (matched == 2 && value == '\r')
                    || (matched == 3 && value == '\n')) {
                matched++;
                if (matched == 4) break;
            } else {
                matched = 0;
            }
            if (headerBytes.size() > 65536) {
                throw new IOException("Request headers are too large");
            }
        }

        if (headerBytes.size() == 0) return null;

        String headerText = headerBytes.toString(StandardCharsets.ISO_8859_1.name());
        String[] lines = headerText.split("\r\n");
        if (lines.length == 0) return null;

        String[] requestLine = lines[0].split(" ", 3);
        if (requestLine.length < 2) return null;

        Map<String, String> headers = new HashMap<>();
        for (int i = 1; i < lines.length; i++) {
            int separator = lines[i].indexOf(':');
            if (separator <= 0) continue;
            String name = lines[i].substring(0, separator).trim().toLowerCase(Locale.US);
            String body = lines[i].substring(separator + 1).trim();
            headers.put(name, body);
        }

        long contentLength = 0;
        if (headers.containsKey("content-length")) {
            try {
                contentLength = Long.parseLong(headers.get("content-length"));
            } catch (NumberFormatException error) {
                throw new IOException("Invalid Content-Length", error);
            }
            if (contentLength < 0) throw new IOException("Invalid Content-Length");
        }

        return new Request(
                requestLine[0].toUpperCase(Locale.US),
                normalizePath(requestLine[1]),
                requestLine[1],
                headers,
                contentLength,
                null
        );
    }

    private byte[] readRequestBody(InputStream input, long contentLength) throws IOException {
        if (contentLength > Integer.MAX_VALUE) {
            throw new IOException("Request body is too large");
        }
        byte[] body = new byte[(int) contentLength];
        int offset = 0;
        while (offset < body.length) {
            int count = input.read(body, offset, body.length - offset);
            if (count < 0) throw new IOException("Unexpected end of request body");
            offset += count;
        }
        return body;
    }

    private String normalizePath(String target) {
        try {
            URI uri = URI.create(target);
            String rawPath = uri.getRawPath();
            if (rawPath == null || rawPath.isEmpty()) return "/";
            return URLDecoder.decode(rawPath, StandardCharsets.UTF_8.name());
        } catch (Exception ignored) {
            return "/";
        }
    }

    private void handleCompleteBackupImport(
            Request request,
            InputStream input,
            OutputStream output
    ) throws IOException {
        if (!("PUT".equals(request.method) || "POST".equals(request.method))) {
            sendJson(output, 405, jsonError("Method not allowed"));
            return;
        }
        if (request.contentLength <= 0) {
            sendJson(output, 400, jsonError("备份文件为空或无法确定文件大小。"));
            return;
        }
        if (request.contentLength > MAX_COMPLETE_BACKUP_ARCHIVE_BYTES) {
            sendJson(output, 400, jsonError("完整备份压缩文件超过 2 GB 上限。"));
            return;
        }

        File uploadedBackup = File.createTempFile("renge-complete-backup-", ".backup", context.getCacheDir());
        CompleteBackupMetadata metadata = null;
        try {
            copyFixedLength(input, uploadedBackup, request.contentLength);
            metadata = installCompleteBackup(uploadedBackup);
            sendCompleteBackupImportResult(output, metadata, request.contentLength);
        } catch (Exception error) {
            JSONObject payload = jsonError(error.getMessage() == null ? "完整备份格式无效。" : error.getMessage());
            try {
                payload.put("cleared", error instanceof CompleteBackupImportException
                        && ((CompleteBackupImportException) error).dataCleared);
            } catch (JSONException ignored) {
            }
            sendJson(output, 400, payload);
        } finally {
            if (metadata != null && !metadata.localStorageFile.delete() && metadata.localStorageFile.exists()) {
                metadata.localStorageFile.deleteOnExit();
            }
            if (!uploadedBackup.delete() && uploadedBackup.exists()) {
                uploadedBackup.deleteOnExit();
            }
        }
    }

    private void sendCompleteBackupImportResult(OutputStream output, CompleteBackupMetadata metadata, long uploadedBytes) throws IOException {
        CompleteBackupImportResponse body = new CompleteBackupImportResponse(
                metadata.exportedAt, uploadedBytes, metadata.localStorageFile, metadata.restoredCounts);
        writeHead(output, 200, "application/json;charset=utf-8", body.length());
        body.writeTo(output);
    }

    private void copyFixedLength(InputStream input, File target, long contentLength) throws IOException {
        try (OutputStream output = new FileOutputStream(target)) {
            byte[] buffer = new byte[64 * 1024];
            long remaining = contentLength;
            while (remaining > 0) {
                int count = input.read(buffer, 0, (int) Math.min(buffer.length, remaining));
                if (count < 0) throw new IOException("备份文件上传不完整。请重新选择文件。");
                output.write(buffer, 0, count);
                remaining -= count;
            }
            output.flush();
        }
    }

    private CompleteBackupMetadata installCompleteBackup(File completeBackup) throws IOException {
        if (!isZipFile(completeBackup)) {
            throw new IOException("仅支持新版 v3 ZIP 完整备份，请重新导出备份文件。");
        }
        return installCompleteBackupZip(completeBackup);
    }

    private boolean isZipFile(File file) throws IOException {
        try (InputStream input = new FileInputStream(file)) {
            return input.read() == 0x50 && input.read() == 0x4b && input.read() == 0x03 && input.read() == 0x04;
        }
    }

    private synchronized CompleteBackupMetadata installCompleteBackupZip(File completeBackup) throws IOException {
        File stagedRoot = new File(context.getCacheDir(), "renge-complete-restore-" + java.util.UUID.randomUUID());
        if (!stagedRoot.mkdirs()) throw new IOException("无法创建备份恢复临时目录。");
        File stagedAppData = new File(stagedRoot, "app-data.json");
        File stagedAssets = new File(stagedRoot, "app-data-assets");
        File stagedLocalStorage = new File(context.getCacheDir(), stagedRoot.getName() + "-local-storage.json");
        boolean installed = false;
        Set<String> referencedAssets = new HashSet<>();
        Set<String> restoredAssets = new HashSet<>();
        boolean dataCleared = false;
        CompleteBackupMetadata metadata = null;
        // ZipFile uses the central directory, including sizes for streamed STORED
        // entries. ZipInputStream cannot read those data-descriptor entries.
        try (ZipFile zipFile = new ZipFile(completeBackup)) {
            long declaredBytes = 0;
            Set<String> archiveNames = new HashSet<>();
            Enumeration<? extends ZipEntry> declaredEntries = zipFile.entries();
            while (declaredEntries.hasMoreElements()) {
                ZipEntry declared = declaredEntries.nextElement();
                if (!archiveNames.add(declared.getName().replace('\\', '/'))) {
                    throw new IOException("ZIP 备份包含重复文件：" + declared.getName());
                }
                if (declared.getSize() < 0 || declared.getSize() > MAX_COMPLETE_BACKUP_EXTRACTED_BYTES - declaredBytes) {
                    throw new IOException("完整备份解压总量超过 8 GB 上限。");
                }
                declaredBytes += declared.getSize();
            }
            byte[] buffer = new byte[64 * 1024];
            long extractedBytes = 0;
            boolean manifestFound = false;
            Enumeration<? extends ZipEntry> entries = zipFile.entries();
            while (entries.hasMoreElements()) {
                ZipEntry entry = entries.nextElement();
                try (CompleteBackupEntryInputStream zipInput = new CompleteBackupEntryInputStream(
                        zipFile.getInputStream(entry), MAX_COMPLETE_BACKUP_EXTRACTED_BYTES - extractedBytes, entry)) {
                    String entryName = entry.getName().replace('\\', '/');
                    if (entry.isDirectory()) {
                        extractedBytes = copyCompleteBackupZipEntry(zipInput, null, buffer, extractedBytes);
                        continue;
                    }
                    if (!manifestFound) {
                        if (!COMPLETE_BACKUP_MANIFEST_FILE.equals(entryName)) {
                            throw new IOException("新版 v3 备份的 backup.json 必须是 ZIP 中的第一个文件。");
                        }
                        // Parse and rewrite the manifest directly from this ZIP entry. The
                        // counting stream keeps the decompression limit without another file pass.
                        metadata = extractCompleteBackupAppData(zipInput, stagedAppData, stagedLocalStorage, referencedAssets);
                        extractedBytes += zipInput.bytesRead;
                        manifestFound = true;
                        continue;
                    }
                    if (COMPLETE_BACKUP_MANIFEST_FILE.equals(entryName)) {
                        throw new IOException("ZIP 备份包含重复的 backup.json。");
                    }

                    File root;
                    File target;
                    if (entryName.startsWith("assets/")) {
                        String relativePath = normalizeCompleteBackupAssetPath(entryName.substring("assets/".length()));
                        if (relativePath == null) throw new IOException("ZIP 图片资源路径非法。");
                        root = stagedAssets;
                        target = new File(root, relativePath);
                        restoredAssets.add(relativePath);
                    } else if (entryName.startsWith("files/")) {
                        String relativePath = normalizeCompleteBackupManagedPath(entryName.substring("files/".length()));
                        if (relativePath == null) throw new IOException("ZIP 应用文件路径非法。");
                        root = stagedRoot;
                        target = new File(root, relativePath);
                    } else {
                        extractedBytes = copyCompleteBackupZipEntry(zipInput, null, buffer, extractedBytes);
                        continue;
                    }

                    String rootCanonicalPath = root.getCanonicalPath() + File.separator;
                    if (!target.getCanonicalPath().startsWith(rootCanonicalPath)) {
                        throw new IOException("ZIP 应用文件路径越界。");
                    }
                    File parent = target.getParentFile();
                    if (parent != null && !parent.mkdirs() && !parent.isDirectory()) {
                        throw new IOException("无法创建应用文件目录。");
                    }
                    try (OutputStream fileOutput = new BufferedOutputStream(new FileOutputStream(target))) {
                        extractedBytes = copyCompleteBackupZipEntry(zipInput, fileOutput, buffer, extractedBytes);
                    }
                }
            }
            if (!manifestFound || metadata == null) {
                throw new IOException("ZIP 备份缺少 backup.json。");
            }
            for (String asset : referencedAssets) {
                if (!restoredAssets.contains(asset)) {
                    throw new IOException("备份缺少图片资源：assets/" + asset);
                }
            }
            // Finish decompression, path checks and CRC validation before touching
            // the current installation. Cached directories can then move in place.
            dataCleared = true;
            clearAppData();
            if (stagedAssets.exists() && !stagedAssets.renameTo(appDataAssetsDirectory)) {
                throw new IOException("无法安装恢复后的图片资源。");
            }
            for (String root : COMPLETE_BACKUP_MANAGED_ROOTS) {
                File staged = new File(stagedRoot, root);
                File target = new File(context.getFilesDir(), root);
                if (staged.exists()) {
                    if (!staged.renameTo(target)) throw new IOException("无法安装恢复后的应用文件：" + root);
                } else if (!target.mkdirs() && !target.isDirectory()) {
                    throw new IOException("无法准备应用文件目录：" + root);
                }
            }
            copyFileAtomically(stagedAppData, appDataFile);
            if (!appDataFile.isFile() || appDataFile.length() != stagedAppData.length()) {
                throw new IOException("恢复后的应用主数据未完整写入。");
            }
            installed = true;
            return metadata;
        } catch (IOException error) {
            if (dataCleared && !(error instanceof CompleteBackupImportException)) {
                throw new CompleteBackupImportException(
                        "当前数据已清空，但备份恢复失败：" + error.getMessage(),
                        error
                );
            }
            throw error;
        } finally {
            try { deleteRecursively(stagedRoot); } catch (IOException ignored) { }
            if (!installed && !stagedLocalStorage.delete() && stagedLocalStorage.exists()) stagedLocalStorage.deleteOnExit();
        }
    }

    private long copyCompleteBackupZipEntry(
            InputStream input,
            OutputStream output,
            byte[] buffer,
            long totalBytes
    ) throws IOException {
        int count;
        while ((count = input.read(buffer)) != -1) {
            totalBytes += count;
            if (totalBytes > MAX_COMPLETE_BACKUP_EXTRACTED_BYTES) {
                throw new IOException("完整备份解压总量超过 8 GB 上限。");
            }
            if (output != null) output.write(buffer, 0, count);
        }
        return totalBytes;
    }

    private void copyImportedJsonValue(
            JsonReader reader,
            JsonWriter writer,
            Set<String> referencedAssets
    ) throws IOException {
        JsonToken token = reader.peek();
        switch (token) {
            case BEGIN_OBJECT:
                reader.beginObject();
                writer.beginObject();
                while (reader.hasNext()) {
                    String name = reader.nextName();
                    writer.name(name);
                    copyImportedJsonValue(reader, writer, referencedAssets);
                }
                reader.endObject();
                writer.endObject();
                return;
            case BEGIN_ARRAY:
                reader.beginArray();
                writer.beginArray();
                while (reader.hasNext()) copyImportedJsonValue(reader, writer, referencedAssets);
                reader.endArray();
                writer.endArray();
                return;
            case STRING:
                String value = reader.nextString();
                if (referencedAssets != null && value.startsWith(COMPLETE_BACKUP_ASSET_PREFIX)) {
                    String archivePath = value.substring(COMPLETE_BACKUP_ASSET_PREFIX.length())
                            .replace('\\', '/');
                    String relativePath = archivePath.startsWith("assets/")
                            ? normalizeCompleteBackupAssetPath(archivePath.substring("assets/".length()))
                            : null;
                    if (relativePath == null) throw new IOException("图片资源引用路径非法。");
                    referencedAssets.add(relativePath);
                    writer.value("/api/app-data/assets/" + encodePathSegments(relativePath));
                } else {
                    writer.value(value);
                }
                return;
            case NUMBER:
                writer.value(new BigDecimal(reader.nextString()));
                return;
            case BOOLEAN:
                writer.value(reader.nextBoolean());
                return;
            case NULL:
                reader.nextNull();
                writer.nullValue();
                return;
            default:
                throw new IOException("应用主数据包含不支持的 JSON 值。");
        }
    }

    private CompleteBackupMetadata extractCompleteBackupAppData(
            InputStream manifestInput,
            File stagedAppData,
            File stagedLocalStorage,
            Set<String> referencedAssets
    ) throws IOException {
        String format = null;
        String version = null;
        String exportedAt = null;
        boolean appDataFound = false;
        boolean localStorageFound = false;
        JSONObject restoredCounts = new JSONObject();
        Set<String> fields = new HashSet<>();
        // Do not close the reader: the ZIP stream continues with the next entry.
        JsonReader reader = new JsonReader(new InputStreamReader(manifestInput, StandardCharsets.UTF_8));
        try (JsonWriter writer = new JsonWriter(new BufferedWriter(new OutputStreamWriter(
                new FileOutputStream(stagedAppData), StandardCharsets.UTF_8), 64 * 1024));
             JsonWriter localWriter = new JsonWriter(new BufferedWriter(new OutputStreamWriter(
                new FileOutputStream(stagedLocalStorage), StandardCharsets.UTF_8), 64 * 1024))) {
            reader.beginObject();
            while (reader.hasNext()) {
                String key = reader.nextName();
                if (!fields.add(key)) throw new IOException("备份包含重复字段：" + key);
                switch (key) {
                    case "format":
                        if (reader.peek() != JsonToken.STRING) throw new IOException("备份格式标识无效。");
                        format = reader.nextString();
                        break;
                    case "version":
                        if (reader.peek() != JsonToken.NUMBER) throw new IOException("备份版本无效。");
                        version = reader.nextString();
                        break;
                    case "exportedAt":
                        if (reader.peek() != JsonToken.STRING) throw new IOException("备份导出时间无效。");
                        exportedAt = reader.nextString();
                        break;
                    case "appData":
                        if (reader.peek() != JsonToken.BEGIN_OBJECT) throw new IOException("备份中的应用主数据无效。");
                        copyImportedAppData(reader, writer, referencedAssets, restoredCounts);
                        appDataFound = true;
                        break;
                    case "localStorage":
                        reader.beginObject();
                        localWriter.beginObject();
                        while (reader.hasNext()) {
                            String name = reader.nextName();
                            if (!name.startsWith("renge") || reader.peek() != JsonToken.STRING) {
                                throw new IOException("备份中的本地设置格式无效。");
                            }
                            localWriter.name(name).value(reader.nextString());
                        }
                        reader.endObject();
                        localWriter.endObject();
                        localStorageFound = true;
                        break;
                    default:
                        reader.skipValue();
                }
            }
            reader.endObject();
            if (reader.peek() != JsonToken.END_DOCUMENT) throw new IOException("备份文件包含多余内容。");
        } catch (IllegalStateException | NumberFormatException | JSONException error) {
            throw new IOException("备份 JSON 格式无效。", error);
        }
        if (!"renge-agent-complete-backup".equals(format)) {
            throw new IOException("这不是 Renge Agent 完整备份文件。");
        }
        if (!"3".equals(version)) {
            throw new IOException("仅支持新版 v3 ZIP 完整备份，当前版本：" + (version == null ? "未知" : version) + "。");
        }
        if (exportedAt == null || exportedAt.trim().isEmpty()) throw new IOException("备份缺少导出时间。");
        if (!appDataFound) throw new IOException("备份缺少应用主数据。");
        if (!localStorageFound) throw new IOException("备份缺少本地设置数据。");
        return new CompleteBackupMetadata(exportedAt, 3, stagedLocalStorage, restoredCounts);
    }

    private void copyImportedAppData(JsonReader reader, JsonWriter writer, Set<String> referencedAssets,
                                     JSONObject counts) throws IOException, JSONException {
        reader.beginObject();
        writer.beginObject();
        while (reader.hasNext()) {
            String key = reader.nextName();
            writer.name(key);
            if (Arrays.asList("characterCards", "chatSessions", "personas", "providers", "worldBooks", "chatPresets").contains(key)
                    && reader.peek() == JsonToken.BEGIN_ARRAY) {
                reader.beginArray();
                writer.beginArray();
                int count = 0;
                while (reader.hasNext()) {
                    copyImportedJsonValue(reader, writer, referencedAssets);
                    count++;
                }
                reader.endArray();
                writer.endArray();
                counts.put(key, count);
            } else {
                copyImportedJsonValue(reader, writer, referencedAssets);
            }
        }
        reader.endObject();
        writer.endObject();
    }

    private String encodePathSegments(String path) throws IOException {
        String[] parts = path.split("/");
        for (int index = 0; index < parts.length; index++) {
            parts[index] = URLEncoder.encode(parts[index], "UTF-8").replace("+", "%20");
        }
        return String.join("/", parts);
    }

    private static final class CompleteBackupEntryInputStream extends InputStream {
        private final InputStream input;
        private final long limit;
        private final ZipEntry entry;
        private final CRC32 checksum = new CRC32();
        long bytesRead;

        CompleteBackupEntryInputStream(InputStream input, long limit, ZipEntry entry) {
            this.input = input;
            this.limit = limit;
            this.entry = entry;
        }

        @Override public int read() throws IOException {
            int value = input.read();
            if (value >= 0) {
                count(1);
                checksum.update(value);
            } else verify();
            return value;
        }

        @Override public int read(byte[] buffer, int offset, int length) throws IOException {
            int count = input.read(buffer, offset, length);
            if (count > 0) {
                count(count);
                checksum.update(buffer, offset, count);
            } else if (count < 0) verify();
            return count;
        }

        private void count(int count) throws IOException {
            bytesRead += count;
            if (bytesRead > limit) throw new IOException("完整备份解压总量超过 8 GB 上限。");
            if (entry.getSize() >= 0 && bytesRead > entry.getSize()) throw new IOException("ZIP 备份的文件大小不一致。");
        }

        private void verify() throws IOException {
            if ((entry.getSize() >= 0 && bytesRead != entry.getSize())
                    || (entry.getCrc() >= 0 && checksum.getValue() != entry.getCrc())) {
                throw new IOException("ZIP 备份的文件不完整或校验失败。");
            }
        }

        @Override public void close() throws IOException { input.close(); }
    }

    private void copyFileAtomically(File source, File target) throws IOException {
        File parent = target.getParentFile();
        if (parent != null) parent.mkdirs();
        AtomicFile atomicFile = new AtomicFile(target);
        FileOutputStream output = null;
        try (InputStream input = new BufferedInputStream(new java.io.FileInputStream(source))) {
            output = atomicFile.startWrite();
            byte[] buffer = new byte[64 * 1024];
            int count;
            while ((count = input.read(buffer)) != -1) {
                output.write(buffer, 0, count);
            }
            output.getFD().sync();
            atomicFile.finishWrite(output);
        } catch (IOException error) {
            if (output != null) atomicFile.failWrite(output);
            throw error;
        }
    }

    private static boolean isTavernStorageModule(String path) {
        return "/script.js".equals(path) || "/scripts/extensions.js".equals(path);
    }

    private static String tavernProxyUrl(String remote) throws IOException {
        return "/api/tavern-module-proxy?url=" + URLEncoder.encode(remote, "UTF-8") + "&v=2";
    }

    private String rewriteTavernModule(String source, String remote) throws IOException {
        Pattern imports = Pattern.compile("(\\b(?:from|import)\\s*(?:\\(\\s*)?)(['\"])((?:/|\\.{1,2}/|https://)[^'\"\\s]+)\\2");
        Matcher matcher = imports.matcher(source);
        StringBuffer result = new StringBuffer();
        while (matcher.find()) {
            String path = matcher.group(3);
            String resolved;
            if (isTavernStorageModule(path)) {
                resolved = path;
            } else if (path.endsWith("/data/storage/script.js")) {
                resolved = "/script.js";
            } else if (path.endsWith("/data/storage/scripts/extensions.js")) {
                resolved = "/scripts/extensions.js";
            } else {
                String absolute = URI.create(remote).resolve(path).toString();
                resolved = isTavernModuleUrl(absolute) ? tavernProxyUrl(absolute) : absolute;
            }
            // Modules execute from srcdoc; use an absolute local URL for nested module imports.
            if (resolved.startsWith("/")) resolved = "http://127.0.0.1:" + serverSocket.getLocalPort() + resolved;
            matcher.appendReplacement(result, Matcher.quoteReplacement(matcher.group(1) + matcher.group(2) + resolved + matcher.group(2)));
        }
        matcher.appendTail(result);
        return result.toString();
    }

    private static boolean isTavernModuleUrl(String value) {
        try {
            URI uri = URI.create(value);
            return "https".equals(uri.getScheme()) && Arrays.asList("testingcf.jsdelivr.net", "cdn.jsdelivr.net", "fastly.jsdelivr.net", "gcore.jsdelivr.net").contains(uri.getHost());
        } catch (Exception ignored) { return false; }
    }

    private void serveTavernModule(Request request, OutputStream output) throws IOException {
        if (!"GET".equals(request.method)) {
            sendJson(output, 405, jsonError("Method not allowed"));
            return;
        }
        String remote = "";
        String query = URI.create(request.target).getRawQuery();
        if (query != null) for (String pair : query.split("&")) {
            if (pair.startsWith("url=")) remote = URLDecoder.decode(pair.substring(4), "UTF-8");
        }
        if (!isTavernModuleUrl(remote)) {
            sendJson(output, 400, jsonError("Only jsDelivr modules are supported"));
            return;
        }
        String fallback = remote.replaceFirst("https://[^/]+", "https://cdn.jsdelivr.net");
        for (String candidate : new String[] {remote, fallback}) {
            HttpURLConnection connection = null;
            try {
                connection = openConnection(candidate, "", "text/javascript");
                int status = connection.getResponseCode();
                if (status < 200 || status >= 300) continue;
                String source = new String(readConnectionBody(connection, status), StandardCharsets.UTF_8);
                sendBytes(output, 200, "text/javascript;charset=utf-8", rewriteTavernModule(source, candidate).getBytes(StandardCharsets.UTF_8));
                return;
            } catch (IOException ignored) {
            } finally { if (connection != null) connection.disconnect(); }
        }
        sendJson(output, 502, jsonError("Tavern module download failed"));
    }

    private File tavernFile(String value) throws IOException {
        String name = value.replaceFirst("^/?(?:user/)?files/", "");
        if (!name.matches("[^\\\\/<>:\"|?*\\x00-\\x1f]{1,200}") || name.startsWith(".") || name.endsWith(".") || name.endsWith(" ")) {
            throw new IOException("Invalid Tavern file name");
        }
        return new File(new File(context.getFilesDir(), "tavern-files"), name);
    }

    private void serveTavernFile(Request request, OutputStream output) throws IOException {
        if (!"GET".equals(request.method)) {
            sendJson(output, 405, jsonError("Method not allowed"));
            return;
        }
        File file = tavernFile(request.path.substring("/user/files/".length()));
        AtomicFile atomic = new AtomicFile(file);
        try (InputStream input = atomic.openRead()) {
            sendBytes(output, 200, "application/octet-stream", readAll(input));
        } catch (IOException error) {
            sendJson(output, 404, jsonError("File not found"));
        }
    }

    private synchronized void handleTavernFile(Request request, OutputStream output) throws IOException, JSONException {
        if (!"POST".equals(request.method)) {
            sendJson(output, 405, jsonError("Method not allowed"));
            return;
        }
        JSONObject body = parseJson(request.body);
        File file;
        try { file = tavernFile(body.optString("name", body.optString("path", ""))); }
        catch (IOException error) { sendJson(output, 400, jsonError(error.getMessage())); return; }
        AtomicFile atomic = new AtomicFile(file);
        if (request.path.endsWith("/delete")) {
            atomic.delete();
            sendJson(output, 200, new JSONObject().put("ok", true));
            return;
        }
        byte[] bytes;
        String base64 = body.optString("data", "");
        if (base64.length() % 4 != 0 || !base64.matches("[A-Za-z0-9+/]*={0,2}")) {
            sendJson(output, 400, jsonError("Invalid base64 file data"));
            return;
        }
        bytes = Base64.decode(base64, Base64.DEFAULT);
        FileOutputStream stream = null;
        try {
            stream = atomic.startWrite();
            stream.write(bytes);
            atomic.finishWrite(stream);
        } catch (IOException error) {
            atomic.failWrite(stream);
            throw error;
        }
        sendJson(output, 200, new JSONObject().put("path", "user/files/" + file.getName()));
    }

    private boolean isCompleteBackupManagedRoot(String root) {
        for (String allowed : COMPLETE_BACKUP_MANAGED_ROOTS) {
            if (allowed.equals(root)) return true;
        }
        return false;
    }

    private String normalizeCompleteBackupManagedPath(String value) {
        if (value == null || value.isEmpty()) return null;
        String normalized = value.replace('\\', '/');
        if (normalized.startsWith("/")) return null;
        String[] parts = normalized.split("/", -1);
        if (parts.length < 2 || !isCompleteBackupManagedRoot(parts[0])) return null;
        for (String part : parts) {
            if (part.isEmpty() || ".".equals(part) || "..".equals(part)
                    || part.matches(".*[<>:\"|?*\\x00-\\x1f].*")
                    || part.endsWith(".") || part.endsWith(" ")
                    || part.matches("(?i)^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\\.|$).*$")) {
                return null;
            }
        }
        return normalized;
    }

    private String normalizeCompleteBackupAssetPath(String value) {
        if (value == null || value.isEmpty()) return null;
        String normalized = value.replace('\\', '/');
        if (normalized.startsWith("/")) return null;
        String[] parts = normalized.split("/", -1);
        for (String part : parts) {
            if (part.isEmpty() || ".".equals(part) || "..".equals(part)
                    || part.matches(".*[<>:\"|?*\\x00-\\x1f].*")
                    || part.endsWith(".") || part.endsWith(" ")
                    || part.matches("(?i)^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\\.|$).*$")) {
                return null;
            }
        }
        return isSupportedImageAsset(normalized) ? normalized : null;
    }

    private void serveHtmlPreviewImage(Request request, OutputStream output) throws IOException {
        if (!"GET".equals(request.method)) {
            sendJson(output, 405, jsonError("Method not allowed"));
            return;
        }
        try {
            URL url = new URL(queryParameter(request.target, "url"));
            for (int redirects = 0; redirects <= 4; redirects++) {
                String host = url.getHost().toLowerCase(Locale.US);
                if (!("http".equals(url.getProtocol()) || "https".equals(url.getProtocol()))
                        || url.getUserInfo() != null || (url.getPort() != -1 && url.getPort() != 80 && url.getPort() != 443)
                        || "localhost".equals(host) || host.endsWith(".localhost") || host.endsWith(".local")) {
                    throw new IOException("Invalid image URL");
                }
                for (InetAddress address : InetAddress.getAllByName(host)) {
                    byte[] raw = address.getAddress();
                    if (address.isAnyLocalAddress() || address.isLoopbackAddress() || address.isLinkLocalAddress()
                            || address.isSiteLocalAddress() || address.isMulticastAddress()
                            || (raw.length == 4 && ((raw[0] & 255) == 0 || (raw[0] & 255) >= 224
                                || ((raw[0] & 255) == 100 && (raw[1] & 255) >= 64 && (raw[1] & 255) <= 127)
                                || ((raw[0] & 255) == 198 && ((raw[1] & 255) == 18 || (raw[1] & 255) == 19)
                                    && host.matches("[0-9.]+"))))
                            || (raw.length == 16 && (raw[0] & 0xe0) != 0x20)) {
                        throw new IOException("Image URL points to a local network");
                    }
                }
                HttpURLConnection connection = (HttpURLConnection) url.openConnection();
                connection.setConnectTimeout(8000);
                connection.setReadTimeout(20000);
                connection.setInstanceFollowRedirects(false);
                connection.setRequestProperty("Accept", "image/avif,image/webp,image/*,*/*;q=0.8");
                try {
                    int status = connection.getResponseCode();
                    if (status == 301 || status == 302 || status == 303 || status == 307 || status == 308) {
                        url = new URL(url, connection.getHeaderField("Location"));
                        continue;
                    }
                    if (status < 200 || status >= 300 || connection.getContentLengthLong() > 20 * 1024 * 1024) {
                        throw new IOException("Remote image unavailable");
                    }
                    ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                    try (InputStream input = connection.getInputStream()) {
                        byte[] chunk = new byte[8192];
                        int count;
                        while ((count = input.read(chunk)) != -1) {
                            if (bytes.size() + count > 20 * 1024 * 1024) throw new IOException("Image exceeds 20MB");
                            bytes.write(chunk, 0, count);
                        }
                    }
                    byte[] image = bytes.toByteArray();
                    String type = htmlPreviewImageType(image);
                    if (type.isEmpty()) throw new IOException("Remote resource is not an image");
                    String headers = "HTTP/1.1 200 OK\r\nContent-Type: " + type + "\r\nContent-Length: " + image.length
                            + "\r\nCache-Control: public, max-age=3600\r\nX-Content-Type-Options: nosniff"
                            + "\r\nContent-Security-Policy: sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:"
                            + "\r\nAccess-Control-Allow-Origin: *\r\nCross-Origin-Resource-Policy: cross-origin\r\nConnection: close\r\n\r\n";
                    output.write(headers.getBytes(StandardCharsets.UTF_8));
                    output.write(image);
                    return;
                } finally { connection.disconnect(); }
            }
            throw new IOException("Too many image redirects");
        } catch (Exception error) {
            sendJson(output, 502, jsonError("图片加载失败"));
        }
    }

    private static String htmlPreviewImageType(byte[] bytes) {
        if (bytes.length < 12) return "";
        if (Arrays.equals(Arrays.copyOf(bytes, 8), new byte[]{(byte)137, 80, 78, 71, 13, 10, 26, 10})) return "image/png";
        if ((bytes[0] & 255) == 255 && (bytes[1] & 255) == 216 && (bytes[2] & 255) == 255) return "image/jpeg";
        String signature = new String(bytes, 0, 12, StandardCharsets.US_ASCII);
        if (signature.startsWith("GIF87a") || signature.startsWith("GIF89a")) return "image/gif";
        if (signature.startsWith("RIFF") && signature.endsWith("WEBP")) return "image/webp";
        if (signature.substring(4, 8).equals("ftyp") && (signature.endsWith("avif") || signature.endsWith("avis"))) return "image/avif";
        if (bytes[0] == 66 && bytes[1] == 77) return "image/bmp";
        if (bytes[0] == 0 && bytes[1] == 0 && bytes[2] == 1 && bytes[3] == 0) return "image/x-icon";
        String text = new String(bytes, 0, Math.min(bytes.length, 4096), StandardCharsets.UTF_8);
        if (Pattern.compile("^\\s*(?:<\\?xml[^>]*>\\s*|<!--[\\s\\S]*?-->\\s*)*<svg\\b", Pattern.CASE_INSENSITIVE).matcher(text).find()) return "image/svg+xml";
        return "";
    }

    private String queryParameter(String target, String name) {
        try {
            String query = URI.create(target).getRawQuery();
            if (query == null) return null;
            for (String part : query.split("&")) {
                int separator = part.indexOf('=');
                String key = URLDecoder.decode(separator >= 0 ? part.substring(0, separator) : part, "UTF-8");
                if (name.equals(key)) {
                    return URLDecoder.decode(separator >= 0 ? part.substring(separator + 1) : "", "UTF-8");
                }
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    private void collectCompleteBackupManagedFiles(File root, File directory, String relativeDirectory, JSONArray files) throws IOException, JSONException {
        File[] children = directory.listFiles();
        if (children == null) return;
        String canonicalRoot = root.getCanonicalPath() + File.separator;
        for (File child : children) {
            String canonicalChild = child.getCanonicalPath();
            if (!canonicalChild.startsWith(canonicalRoot)) continue;
            String relativePath = relativeDirectory + "/" + child.getName();
            if (child.isDirectory()) {
                collectCompleteBackupManagedFiles(root, child, relativePath, files);
            } else if (child.isFile()) {
                String safePath = normalizeCompleteBackupManagedPath(relativePath);
                if (safePath != null) {
                    files.put(new JSONObject().put("path", safePath).put("size", child.length()));
                }
            }
        }
    }

    private JSONArray listCompleteBackupManagedFiles() throws IOException, JSONException {
        JSONArray files = new JSONArray();
        for (String name : COMPLETE_BACKUP_MANAGED_ROOTS) {
            File root = new File(context.getFilesDir(), name);
            if (root.isDirectory()) collectCompleteBackupManagedFiles(root, root, name, files);
        }
        return files;
    }

    private void serveCompleteBackupManagedFile(Request request, OutputStream output) throws IOException, JSONException {
        if (!"GET".equals(request.method)) {
            sendJson(output, 405, jsonError("Method not allowed"));
            return;
        }
        String relativePath = normalizeCompleteBackupManagedPath(queryParameter(request.target, "path"));
        if (relativePath == null) {
            sendJson(output, 400, jsonError("应用文件路径非法。"));
            return;
        }
        String[] parts = relativePath.split("/");
        File root = new File(context.getFilesDir(), parts[0]);
        File file = new File(root, relativePath.substring(parts[0].length() + 1));
        String rootPath = root.getCanonicalPath() + File.separator;
        String filePath = file.getCanonicalPath();
        if (!filePath.startsWith(rootPath) || !file.isFile()) {
            sendJson(output, 404, jsonError("应用文件不存在。"));
            return;
        }
        writeHead(output, 200, "application/octet-stream", file.length());
        try (InputStream input = new BufferedInputStream(new FileInputStream(file))) {
            byte[] buffer = new byte[64 * 1024];
            int count;
            while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
        }
    }

    private void serveSessionImage(Request request, OutputStream output) throws IOException, JSONException {
        String[] parts = request.path.substring("/api/session-images/".length()).split("/", -1);
        if (parts.length == 0 || !parts[0].matches("[A-Za-z0-9_-]{1,128}")) {
            sendJson(output, 400, jsonError("非法 sessionId"));
            return;
        }
        File root = new File(context.getFilesDir(), "session-images");
        File sessionDirectory = new File(root, parts[0]);
        if (parts.length == 1 && "DELETE".equals(request.method)) {
            deleteRecursively(sessionDirectory);
            sendJson(output, 200, new JSONObject().put("ok", true));
            return;
        }
        if (parts.length != 2 || !"GET".equals(request.method)) {
            sendJson(output, 405, jsonError("Method not allowed"));
            return;
        }
        if (!parts[1].matches("[A-Za-z0-9._-]{1,200}")) {
            sendJson(output, 400, jsonError("非法文件名"));
            return;
        }
        File file = new File(sessionDirectory, parts[1]);
        String rootPath = sessionDirectory.getCanonicalPath() + File.separator;
        String filePath = file.getCanonicalPath();
        if (!filePath.startsWith(rootPath) || !file.isFile()) {
            sendJson(output, 404, jsonError("图片不存在"));
            return;
        }
        writeHead(output, 200, mimeType(file.getName()), file.length());
        try (InputStream input = new BufferedInputStream(new FileInputStream(file))) {
            byte[] buffer = new byte[64 * 1024];
            int count;
            while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
        }
    }

    private void handleApi(Request request, OutputStream output) throws IOException, JSONException {
        if ("/api/characters/chats".equals(request.path)) {
            if (!"POST".equals(request.method)) { sendJson(output, 405, jsonError("Method not allowed")); return; }
            JSONObject body = parseJson(request.body);
            JSONArray result = readCharacterChats(body.optString("avatar_url", ""));
            sendBytes(output, 200, "application/json;charset=utf-8", result.toString().getBytes(StandardCharsets.UTF_8));
            return;
        }
        if ("/api/backends/chat-completions/generate".equals(request.path) || "/api/backends/chat-completions/status".equals(request.path)) {
            handleTavernCompletion(request, output);
            return;
        }
        if ("/api/tavern-module-proxy".equals(request.path)) {
            serveTavernModule(request, output);
            return;
        }
        if ("/api/files/upload".equals(request.path) || "/api/files/delete".equals(request.path)) {
            handleTavernFile(request, output);
            return;
        }
        if ("/api/app-data/backup-files".equals(request.path)) {
            if (!"GET".equals(request.method)) {
                sendJson(output, 405, jsonError("Method not allowed"));
                return;
            }
            sendBytes(output, 200, "application/json;charset=utf-8",
                    new JSONObject().put("files", listCompleteBackupManagedFiles()).toString().getBytes(StandardCharsets.UTF_8));
            return;
        }
        if ("/api/app-data/backup-file".equals(request.path)) {
            serveCompleteBackupManagedFile(request, output);
            return;
        }
        if (request.path.startsWith("/api/session-images/")) {
            serveSessionImage(request, output);
            return;
        }
        if ("/api/app-data/assets".equals(request.path)) {
            if (!"POST".equals(request.method)) {
                sendJson(output, 405, jsonError("Method not allowed"));
                return;
            }
            handleUploadAppDataAsset(request, output);
            return;
        }
        if (request.path.startsWith("/api/app-data/assets/")) {
            if (!"GET".equals(request.method)) {
                sendJson(output, 405, jsonError("Method not allowed"));
                return;
            }
            serveAppDataAsset(request.path, output);
            return;
        }
        if ("/api/pi/file-tool".equals(request.path)) {
            if (!"POST".equals(request.method)) { sendJson(output, 405, jsonError("Method not allowed")); return; }
            sendJson(output, 200, PiFileToolSnapshot.execute(parseJson(request.body)));
            return;
        }
        if ("/api/workspace-files".equals(request.path)) {
            if (!"POST".equals(request.method)) { sendJson(output, 405, jsonError("Method not allowed")); return; }
            handleTemporaryWorkspaceFiles(parseJson(request.body), output);
            return;
        }
        if ("/api/app-data".equals(request.path)) {
            handleAppData(request, output);
            return;
        }

        if ("/api/pi/session".equals(request.path)) {
            if (!"DELETE".equals(request.method)) {
                sendJson(output, 405, jsonError("Method not allowed"));
                return;
            }
            JSONObject body = parseJson(request.body);
            String sessionId = body.optString("sessionId", "").trim();
            if (!sessionId.isEmpty()) piSessions.remove(sessionId);
            JSONObject payload = new JSONObject();
            payload.put("ok", true);
            sendJson(output, 200, payload);
            return;
        }

        if (!"POST".equals(request.method)) {
            sendJson(output, 405, jsonError("Method not allowed"));
            return;
        }

        JSONObject body = parseJson(request.body);

        if ("/api/pi/tool-result".equals(request.path)) {
            JSONObject payload = new JSONObject();
            payload.put("ok", true);
            sendJson(output, 200, payload);
            return;
        }

        if ("/api/pi/abort".equals(request.path)) {
            String runId = body.optString("runId", "").trim();
            HttpURLConnection connection = activePiRuns.remove(runId);
            if (connection != null) connection.disconnect();
            JSONObject payload = new JSONObject();
            payload.put("ok", true);
            payload.put("aborted", connection != null);
            sendJson(output, 200, payload);
            return;
        }

        if ("/api/pi/session-activity".equals(request.path)) {
            if (body.optString("sessionId", "").trim().isEmpty() || !(body.opt("frozen") instanceof Boolean)) {
                sendJson(output, 400, jsonError("缺少 sessionId 或 frozen"));
                return;
            }
            // Android holds no AgentSession or extension runner between requests.
            // Keep the passive compaction snapshot so switching preserves context.
            JSONObject payload = new JSONObject();
            payload.put("ok", true);
            payload.put("released", 0);
            payload.put("pending", 0);
            sendJson(output, 200, payload);
            return;
        }

        if ("/api/pi/set-auto-compaction".equals(request.path)) {
            PiSessionState state = getPiSessionState(body);
            state.autoCompactionEnabled = body.optBoolean("enabled", true);
            JSONObject payload = new JSONObject();
            payload.put("ok", true);
            payload.put("enabled", state.autoCompactionEnabled);
            sendJson(output, 200, payload);
            return;
        }

        if ("/api/pi/compact".equals(request.path)) {
            PiSessionState state = getPiSessionState(body);
            PiContextSnapshot snapshot = new PiContextSnapshot(
                    body.optJSONArray("originalMessages"), body.optJSONArray("compactedMessages")
            );
            state.compactedContext = snapshot;
            state.estimatedTokens = snapshot.estimatedTokens();
            state.compactionCount += 1;
            JSONObject payload = new JSONObject();
            payload.put("ok", true);
            payload.put("result", "Android 会话摘要已保存，后续请求将复用压缩后的上下文。");
            payload.put("contextUsage", state.contextUsage());
            sendJson(output, 200, payload);
            return;
        }

        if ("/api/pocket/tts".equals(request.path)) {
            handlePocketTts(output, body);
            return;
        }

        ProviderTarget target = getProviderTarget(body);

        if ("/api/providers/models".equals(request.path)) {
            proxyJson(output, target.apiBaseUrl + "/models", target.apiKey, "GET", null);
            return;
        }

        if ("/api/chat/completions".equals(request.path)) {
            JSONObject upstreamRequest = body.optJSONObject("request");
            if (upstreamRequest == null) {
                sendJson(output, 400, jsonError("缺少 request"));
                return;
            }

            JSONObject providerRequest = "responses".equals(target.apiType)
                    ? buildResponsesApiRequest(upstreamRequest)
                    : upstreamRequest;
            String endpoint = "responses".equals(target.apiType)
                    ? "/responses"
                    : "/chat/completions";

            if (providerRequest.optBoolean("stream", false)) {
                proxyStream(output, target.apiBaseUrl + endpoint, target.apiKey, providerRequest);
            } else {
                proxyJson(output, target.apiBaseUrl + endpoint, target.apiKey, "POST", providerRequest, 0);
            }
            return;
        }

        if ("/api/pi/chat".equals(request.path)) {
            proxyPiChat(output, target, body);
            return;
        }

        sendJson(output, 404, jsonError("Not found"));
    }

    private PiSessionState getPiSessionState(JSONObject body) {
        String sessionId = body.optString("sessionId", "").trim();
        if (sessionId.isEmpty()) sessionId = body.optString("runId", "android-pi-session").trim();
        if (sessionId.isEmpty()) sessionId = "android-pi-session";
        return piSessions.computeIfAbsent(sessionId, ignored -> new PiSessionState());
    }

    private void handleAppData(Request request, OutputStream output) throws IOException, JSONException {
        if ("GET".equals(request.method)) {
            sendAppData(output);
            return;
        }

        if ("PUT".equals(request.method)
                || "POST".equals(request.method)
                || "PATCH".equals(request.method)) {
            JSONObject body = parseJson(request.body);
            Object data = body.has("data") ? body.get("data") : body;
            JSONObject sessionVersions = null;
            if ("PATCH".equals(request.method) || body.has("sessionPatch")) {
                try {
                    sessionVersions = patchAppData(data, body.optJSONObject("sessionPatch"));
                } catch (AppDataSessionPatch.ConflictException error) {
                    sendJson(output, 409, jsonError(error.getMessage()));
                    return;
                }
            } else {
                writeAppData(data);
                sessionVersions = AppDataSessionPatch.versions(data instanceof JSONObject
                        ? ((JSONObject) data).optJSONArray("chatSessions") : null);
            }

            JSONObject payload = new JSONObject();
            payload.put("ok", true);
            if (sessionVersions != null) payload.put("sessionVersions", sessionVersions);
            payload.put("dataDir", context.getFilesDir().getAbsolutePath());
            payload.put("dataFile", appDataFile.getAbsolutePath());
            sendJson(output, 200, payload);
            return;
        }

        if ("DELETE".equals(request.method)) {
            clearAppData();
            JSONObject payload = new JSONObject();
            payload.put("ok", true);
            payload.put("dataDir", context.getFilesDir().getAbsolutePath());
            payload.put("dataFile", appDataFile.getAbsolutePath());
            sendJson(output, 200, payload);
            return;
        }

        sendJson(output, 405, jsonError("Method not allowed"));
    }

    private void handleUploadAppDataAsset(Request request, OutputStream output) throws IOException, JSONException {
        JSONObject body = parseJson(request.body);
        String dataUrl = body.optString("dataUrl", "").trim();
        Matcher matcher = Pattern.compile("^data:(image/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=\\s]+)$", Pattern.CASE_INSENSITIVE).matcher(dataUrl);
        if (!matcher.matches()) {
            sendJson(output, 400, jsonError("仅支持 PNG、JPEG、WebP 或 GIF Base64 图片。"));
            return;
        }
        byte[] bytes;
        try {
            bytes = Base64.decode(matcher.group(2).replaceAll("\\s+", ""), Base64.DEFAULT);
        } catch (IllegalArgumentException error) {
            sendJson(output, 400, jsonError("图片 Base64 格式无效。"));
            return;
        }
        if (bytes.length == 0) {
            sendJson(output, 400, jsonError("图片内容不能为空。"));
            return;
        }
        if (bytes.length > 8 * 1024 * 1024) {
            sendJson(output, 413, jsonError("图片大小不能超过 8 MB。"));
            return;
        }
        String mime = matcher.group(1).toLowerCase(Locale.US);
        String extension = "image/jpeg".equals(mime) ? ".jpg" : "image/webp".equals(mime) ? ".webp" : "image/gif".equals(mime) ? ".gif" : ".png";
        String hash;
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(bytes);
            StringBuilder hex = new StringBuilder(digest.length * 2);
            for (byte value : digest) hex.append(String.format(Locale.US, "%02x", value));
            hash = hex.substring(0, 32);
        } catch (NoSuchAlgorithmException error) {
            throw new IOException("SHA-256 unavailable", error);
        }
        String fileName = "pocket-" + hash + extension;
        if (!appDataAssetsDirectory.exists() && !appDataAssetsDirectory.mkdirs()) {
            throw new IOException("无法创建图片资源目录。");
        }
        File targetFile = new File(appDataAssetsDirectory, fileName);
        if (!targetFile.exists()) {
            AtomicFile atomic = new AtomicFile(targetFile);
            FileOutputStream stream = atomic.startWrite();
            try {
                stream.write(bytes);
                atomic.finishWrite(stream);
            } catch (IOException error) {
                atomic.failWrite(stream);
                throw error;
            }
        }
        sendJson(output, 200, new JSONObject().put("url", "/api/app-data/assets/" + fileName));
    }

    private void serveAppDataAsset(String requestPath, OutputStream output) throws IOException {
        String relativePath = requestPath.substring("/api/app-data/assets/".length());
        if (relativePath.isEmpty() || !isSupportedImageAsset(relativePath)) {
            sendJson(output, 404, jsonError("Not found"));
            return;
        }
        File assetFile = new File(appDataAssetsDirectory, relativePath);
        String assetsCanonicalPath = appDataAssetsDirectory.getCanonicalPath() + File.separator;
        if (!assetFile.getCanonicalPath().startsWith(assetsCanonicalPath)) {
            sendJson(output, 403, jsonError("Forbidden"));
            return;
        }
        if (!assetFile.isFile()) {
            sendJson(output, 404, jsonError("Not found"));
            return;
        }
        writeHead(output, 200, mimeType(assetFile.getName()), assetFile.length());
        try (InputStream input = new BufferedInputStream(new FileInputStream(assetFile))) {
            byte[] buffer = new byte[64 * 1024];
            int count;
            while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
        }
    }

    private boolean isSupportedImageAsset(String path) {
        String lower = path.toLowerCase(Locale.US);
        return lower.endsWith(".png")
                || lower.endsWith(".jpg")
                || lower.endsWith(".jpeg")
                || lower.endsWith(".webp")
                || lower.endsWith(".gif")
                || lower.endsWith(".bmp")
                || lower.endsWith(".apng")
                || lower.endsWith(".svg")
                || lower.endsWith(".ico")
                || lower.endsWith(".avif")
                || lower.endsWith(".heic")
                || lower.endsWith(".heif")
                || lower.endsWith(".tif")
                || lower.endsWith(".tiff");
    }

    private synchronized void handleTemporaryWorkspaceFiles(JSONObject body, OutputStream output) throws IOException, JSONException {
        if (!"temporary".equals(body.optString("scope"))) throw new IOException("请通过已授权的 Android 工作区访问文件。");
        File root = new File(context.getCacheDir(), "Temporary Files").getCanonicalFile();
        if (!root.exists() && !root.mkdirs()) throw new IOException("无法创建临时文件夹。");
        String path = body.optString("path", "").replace('\\', '/');
        if (path.startsWith("/") || path.matches("^[a-zA-Z]:.*") || Arrays.asList(path.split("/")).contains("..")) throw new IOException("路径不能越出临时文件夹。");
        File target = path.isEmpty() ? root : new File(root, path).getCanonicalFile();
        if (!target.equals(root) && !target.getPath().startsWith(root.getPath() + File.separator)) throw new IOException("路径不能越出临时文件夹。");
        String operation = body.optString("operation");
        JSONObject result = new JSONObject();
        if ("list".equals(operation)) {
            File[] children = target.listFiles();
            if (children == null) throw new IOException("无法列出目录。");
            Arrays.sort(children, (a, b) -> a.getName().compareTo(b.getName()));
            JSONArray entries = new JSONArray();
            for (File child : children) {
                JSONObject entry = new JSONObject(); entry.put("name", child.getName());
                entry.put("path", path.isEmpty() ? child.getName() : path + "/" + child.getName());
                entry.put("kind", child.isDirectory() ? "directory" : "file"); entry.put("size", child.length()); entries.put(entry);
            }
            result.put("entries", entries); result.put("rootPath", root.getPath());
        } else if ("read".equals(operation) || "readBinary".equals(operation)) {
            if (!target.isFile()) throw new IOException("文件不存在。");
            byte[] bytes; try (InputStream input = new FileInputStream(target)) { bytes = readAll(input); }
            if ("read".equals(operation)) result.put("content", new String(bytes, StandardCharsets.UTF_8));
            else result.put("base64", Base64.encodeToString(bytes, Base64.NO_WRAP));
        } else {
            if (target.equals(root)) throw new IOException("操作必须指向子目录或文件。");
            if ("mkdir".equals(operation)) {
                if (!target.isDirectory() && !target.mkdirs()) throw new IOException("无法创建目录。");
            } else if ("deleteDirectory".equals(operation)) {
                if (target.exists() && !target.isDirectory()) throw new IOException("删除目标必须是目录。");
                if (target.isDirectory()) deleteRecursively(target);
            } else if ("pruneDirectory".equals(operation)) {
                // File.delete only removes empty directories; preserve shared parents.
                if (target.exists() && !target.isDirectory()) throw new IOException("目标不是目录。");
                if (target.isDirectory() && !target.delete()) {
                    String[] children = target.list();
                    if (children == null || children.length == 0) throw new IOException("无法清理空目录。");
                }
            } else if ("write".equals(operation) || "delete".equals(operation)) {
                String actual = null;
                if (target.isFile()) try (InputStream input = new FileInputStream(target)) { actual = new String(readAll(input), StandardCharsets.UTF_8); }
                if (body.has("expectedContent")) {
                    String expected = body.isNull("expectedContent") ? null : body.optString("expectedContent");
                    if (actual == null ? expected != null : !actual.equals(expected)) throw new IOException("文件已被修改，请刷新后重试。");
                }
                if ("write".equals(operation)) writeJsonAtomically(target, body.optString("content", ""));
                else if (!target.isFile() || !target.delete()) throw new IOException("无法删除文件。");
            } else throw new IOException("未知文件操作。");
            result.put("ok", true);
        }
        sendJson(output, 200, result);
    }

    private void writeJsonAtomically(File file, String content) throws IOException {
        File parent = file.getParentFile();
        if (parent != null) parent.mkdirs();
        AtomicFile atomicFile = new AtomicFile(file);
        FileOutputStream output = null;
        try {
            output = atomicFile.startWrite();
            Writer writer = new OutputStreamWriter(output, StandardCharsets.UTF_8);
            writer.write(content);
            writer.flush();
            output.getFD().sync();
            atomicFile.finishWrite(output);
        } catch (IOException error) {
            if (output != null) atomicFile.failWrite(output);
            throw error;
        }
    }

    private synchronized void sendAppData(OutputStream output) throws IOException, JSONException {
        File source = null;
        if (appDataFile.isFile() && appDataFile.length() > 0) {
            source = appDataFile;
        } else if (appDataBackupFile.isFile() && appDataBackupFile.length() > 0) {
            copyFileAtomically(appDataBackupFile, appDataFile);
            if (appDataAssetsBackupDirectory.exists()) {
                if (appDataAssetsDirectory.exists()) deleteRecursively(appDataAssetsDirectory);
                if (!appDataAssetsBackupDirectory.renameTo(appDataAssetsDirectory)) {
                    throw new IOException("无法恢复上一版图片资源。");
                }
            }
            if (appDataManagedBackupDirectory.exists()) {
                for (String root : COMPLETE_BACKUP_MANAGED_ROOTS) {
                    File current = new File(context.getFilesDir(), root);
                    File previous = new File(appDataManagedBackupDirectory, root);
                    if (current.exists()) deleteRecursively(current);
                    if (previous.exists() && !previous.renameTo(current)) {
                        throw new IOException("无法恢复上一版应用文件：" + root);
                    }
                }
                deleteRecursively(appDataManagedBackupDirectory);
            }
            source = appDataFile;
        }

        String prefix = "{\"dataDir\":"
                + JSONObject.quote(context.getFilesDir().getAbsolutePath())
                + ",\"dataFile\":"
                + JSONObject.quote(appDataFile.getAbsolutePath())
                + ",\"data\":";
        byte[] prefixBytes = prefix.getBytes(StandardCharsets.UTF_8);
        byte[] emptyDataBytes = "{}".getBytes(StandardCharsets.UTF_8);
        JSONObject sessionVersions = source == null ? new JSONObject() : readAppDataSessionVersions(source);
        byte[] suffixBytes = (",\"sessionVersions\":" + sessionVersions.toString() + "}").getBytes(StandardCharsets.UTF_8);
        long dataLength = source == null ? emptyDataBytes.length : source.length();
        writeHead(
                output,
                200,
                "application/json;charset=utf-8",
                prefixBytes.length + dataLength + suffixBytes.length
        );
        output.write(prefixBytes);
        if (source == null) {
            output.write(emptyDataBytes);
        } else {
            try (InputStream input = new BufferedInputStream(new java.io.FileInputStream(source))) {
                byte[] buffer = new byte[64 * 1024];
                int count;
                while ((count = input.read(buffer)) != -1) {
                    output.write(buffer, 0, count);
                }
            }
        }
        output.write(suffixBytes);
    }

    private JSONObject readAppDataSessionVersions(File source) throws IOException, JSONException {
        JSONObject versions = new JSONObject();
        // Keep large cards/assets out of memory; only one session is parsed at a time.
        try (JsonReader reader = new JsonReader(new InputStreamReader(
                new BufferedInputStream(new FileInputStream(source)), StandardCharsets.UTF_8))) {
            reader.beginObject();
            while (reader.hasNext()) {
                String key = reader.nextName();
                if (!"chatSessions".equals(key) || reader.peek() == JsonToken.NULL) {
                    reader.skipValue();
                    continue;
                }
                reader.beginArray();
                while (reader.hasNext()) {
                    StringWriter buffer = new StringWriter();
                    try (JsonWriter writer = new JsonWriter(buffer)) {
                        copyImportedJsonValue(reader, writer, null);
                    }
                    JSONObject session = new JSONObject(buffer.toString());
                    String id = session.getString("id");
                    JSONObject version = AppDataSessionPatch.versions(new JSONArray().put(session));
                    versions.put(id, version.get(id));
                }
                reader.endArray();
            }
            reader.endObject();
        }
        return versions;
    }

    private synchronized JSONArray readCharacterChats(String avatar) throws IOException, JSONException {
        return AppDataFileStore.characterChats(appDataFile, avatar);
    }

    private synchronized void writeAppData(Object data) throws IOException {
        try {
            JSONObject normalized = data instanceof JSONObject
                    ? (JSONObject) data
                    : new JSONObject(String.valueOf(data));
            if (appDataFile.isFile()
                    && appDataFile.length() > 0
                    && !appDataAssetsDirectory.exists()) {
                copyFileAtomically(appDataFile, appDataBackupFile);
            }
            AppDataFileStore.write(appDataFile, normalized);
        } catch (JSONException error) {
            throw new IOException(error);
        }
    }

    private synchronized JSONObject patchAppData(Object data, JSONObject sessionPatch) throws IOException {
        try {
            JSONObject patch = data instanceof JSONObject
                    ? (JSONObject) data
                    : new JSONObject(String.valueOf(data));
            if (patch.has("chatSessions")) throw new AppDataSessionPatch.ConflictException();
            File source = appDataFile.isFile() && appDataFile.length() > 0
                    ? appDataFile
                    : appDataBackupFile;
            JSONObject versions = source.isFile() && source.length() > 0
                    ? readAppDataSessionVersions(source) : new JSONObject();
            if (appDataFile.isFile() && appDataFile.length() > 0 && !appDataAssetsDirectory.exists()) {
                copyFileAtomically(appDataFile, appDataBackupFile);
            }
            return AppDataFileStore.patch(source, appDataFile, patch, sessionPatch, versions);
        } catch (JSONException error) {
            throw new IOException(error);
        }
    }

    private void deleteRecursively(File file) throws IOException {
        if (file == null || !file.exists()) return;
        if (file.isDirectory()) {
            File[] children = file.listFiles();
            if (children != null) {
                for (File child : children) deleteRecursively(child);
            }
        }
        if (!file.delete() && file.exists()) {
            throw new IOException("无法删除应用数据：" + file.getAbsolutePath());
        }
    }

    private synchronized void clearAppData() throws IOException {
        new AtomicFile(appDataFile).delete();
        new AtomicFile(appDataBackupFile).delete();
        deleteRecursively(appDataAssetsDirectory);
        deleteRecursively(appDataAssetsBackupDirectory);
        deleteRecursively(appDataManagedBackupDirectory);
        WebStorage.getInstance().deleteAllData();
        boolean preferencesCleared = context.getSharedPreferences("renge_android_workspace", Context.MODE_PRIVATE)
                .edit()
                .clear()
                .commit();
        if (!preferencesCleared) throw new IOException("无法清除 Android 工作区设置。");
        for (String name : COMPLETE_BACKUP_MANAGED_ROOTS) {
            deleteRecursively(new File(context.getFilesDir(), name));
        }
    }

    private JSONObject tavernObject(Object value) throws JSONException {
        if (value instanceof JSONObject) return (JSONObject) value;
        if (value == null || value == JSONObject.NULL || value.toString().trim().isEmpty()) return new JSONObject();
        Object parsed = new Yaml(new SafeConstructor(new LoaderOptions())).load(value.toString());
        if (parsed instanceof Map) return new JSONObject((Map<?, ?>) parsed);
        JSONObject result = new JSONObject();
        if (parsed instanceof Iterable) {
            for (Object part : (Iterable<?>) parsed) if (part instanceof Map) {
                JSONObject fields = new JSONObject((Map<?, ?>) part);
                for (Iterator<String> keys = fields.keys(); keys.hasNext();) {
                    String key = keys.next();
                    result.put(key, fields.get(key));
                }
            }
            return result;
        }
        throw new JSONException("Tavern options must be a YAML object");
    }

    private String firstTavernValue(JSONObject body, String... fields) {
        for (String field : fields) {
            String value = body.optString(field, "").trim();
            if (!value.isEmpty()) return value;
        }
        return "";
    }

    private void handleTavernCompletion(Request request, OutputStream output) throws IOException, JSONException {
        if (!"POST".equals(request.method)) { sendJson(output, 405, jsonError("Method not allowed")); return; }
        JSONObject body = parseJson(request.body);
        String base = firstTavernValue(body, "reverse_proxy", "custom_url", "apiBaseUrl", "apiurl").replaceAll("/+$", "").replaceFirst("/(?:chat/completions|models)$", "");
        if (!(base.startsWith("https://") || base.startsWith("http://"))) {
            sendJson(output, 400, jsonError("Missing provider URL")); return;
        }
        JSONObject headers = tavernObject(body.opt("custom_include_headers"));
        String key = firstTavernValue(body, "proxy_password", "apiKey", "api_key", "key");
        JSONObject upstream = new JSONObject();
        copyJsonFields(body, upstream, new String[] {"model", "messages", "max_tokens", "max_completion_tokens", "temperature", "top_p", "frequency_penalty", "presence_penalty", "seed", "stop", "stream", "stream_options", "tools", "tool_choice", "response_format", "reasoning_effort", "logit_bias", "n"});
        mergeTavernObject(upstream, tavernObject(body.opt("custom_include_body")));
        Object excluded = body.opt("custom_exclude_body");
        if (excluded != null && excluded != JSONObject.NULL && !excluded.toString().trim().isEmpty()) {
            Object parsed = new Yaml(new SafeConstructor(new LoaderOptions())).load(excluded.toString());
            if (parsed instanceof Iterable) {
                for (Object path : (Iterable<?>) parsed) deleteTavernPath(upstream, String.valueOf(path));
            } else {
                for (String path : excluded.toString().split("[,\\n]")) deleteTavernPath(upstream, path.trim());
            }
        }
        boolean status = request.path.endsWith("/status");
        HttpURLConnection connection = openConnection(base + (status ? "/models" : "/chat/completions"), key, upstream.optBoolean("stream") ? "text/event-stream" : "application/json");
        try {
            if (!status) connection.setReadTimeout(0);
            connection.setRequestMethod(status ? "GET" : "POST");
            for (Iterator<String> names = headers.keys(); names.hasNext();) {
                String name = names.next();
                if (!name.matches("(?i)host|content-length|connection|transfer-encoding|cookie")) connection.setRequestProperty(name, headers.getString(name));
            }
            if (!status) {
                connection.setDoOutput(true);
                try (OutputStream destination = connection.getOutputStream()) { destination.write(upstream.toString().getBytes(StandardCharsets.UTF_8)); }
            }
            int code = connection.getResponseCode();
            if (!status && upstream.optBoolean("stream") && code >= 200 && code < 300) {
                writeHead(output, code, "text/event-stream;charset=utf-8", -1);
                output.flush();
                try (InputStream input = connection.getInputStream()) {
                    byte[] buffer = new byte[8192];
                    int count;
                    while ((count = input.read(buffer)) != -1) { output.write(buffer, 0, count); output.flush(); }
                }
            } else {
                sendBytes(output, code, "application/json;charset=utf-8", readConnectionBody(connection, code));
            }
        } finally { connection.disconnect(); }
    }

    private void mergeTavernObject(JSONObject target, JSONObject patch) throws JSONException {
        for (Iterator<String> keys = patch.keys(); keys.hasNext();) {
            String key = keys.next();
            if (target.opt(key) instanceof JSONObject && patch.opt(key) instanceof JSONObject) {
                mergeTavernObject(target.getJSONObject(key), patch.getJSONObject(key));
            } else { target.put(key, patch.get(key)); }
        }
    }

    private void deleteTavernPath(JSONObject target, String path) {
        String[] parts = path.split("\\.");
        for (int index = 0; index < parts.length - 1; index++) {
            target = target.optJSONObject(parts[index]);
            if (target == null) return;
        }
        if (parts.length > 0) target.remove(parts[parts.length - 1]);
    }

    private ProviderTarget getProviderTarget(JSONObject body) throws JSONException {
        String apiBaseUrl = body.optString("apiBaseUrl", "").trim().replaceAll("/+$", "");
        String apiKey = body.optString("apiKey", "");
        String apiType = normalizeProviderApiType(body.optString("apiType", ""));
        if (apiBaseUrl.isEmpty()) {
            throw new JSONException("缺少 apiBaseUrl");
        }
        return new ProviderTarget(apiBaseUrl, apiKey, apiType);
    }

    private String normalizeProviderApiType(String value) {
        String normalized = value == null
                ? ""
                : value.trim().toLowerCase(Locale.US).replaceAll("[_\\s]+", "-");
        return "responses".equals(normalized) || "responses-api".equals(normalized)
                ? "responses"
                : "chat-completions";
    }

    private void copyJsonFields(JSONObject source, JSONObject target, String[] keys) throws JSONException {
        for (String key : keys) {
            if (source.has(key)) target.put(key, source.get(key));
        }
    }

    private Object convertResponsesInputContent(Object rawContent) throws JSONException {
        if (!(rawContent instanceof JSONArray)) return rawContent;
        JSONArray source = (JSONArray) rawContent;
        JSONArray content = new JSONArray();
        for (int index = 0; index < source.length(); index += 1) {
            JSONObject part = source.optJSONObject(index);
            if (part == null) continue;
            String type = part.optString("type", "");
            if ("text".equals(type) || "output_text".equals(type)) {
                if (part.has("text")) {
                    JSONObject inputText = new JSONObject();
                    inputText.put("type", "input_text");
                    inputText.put("text", part.optString("text", ""));
                    content.put(inputText);
                }
            } else if ("image_url".equals(type)) {
                Object rawImageUrl = part.opt("image_url");
                String imageUrl = rawImageUrl instanceof JSONObject
                        ? ((JSONObject) rawImageUrl).optString("url", "")
                        : String.valueOf(rawImageUrl == null ? "" : rawImageUrl);
                if (!imageUrl.isEmpty()) {
                    JSONObject inputImage = new JSONObject();
                    inputImage.put("type", "input_image");
                    inputImage.put("image_url", imageUrl);
                    if (rawImageUrl instanceof JSONObject) {
                        String detail = ((JSONObject) rawImageUrl).optString("detail", "");
                        if (!detail.isEmpty()) inputImage.put("detail", detail);
                    }
                    content.put(inputImage);
                }
            } else if (
                    "input_text".equals(type)
                            || "input_image".equals(type)
                            || "input_file".equals(type)
            ) {
                content.put(new JSONObject(part.toString()));
            }
        }
        return content;
    }

    private boolean hasResponsesMessageContent(Object content) {
        if (content instanceof String) return !((String) content).isEmpty();
        return content instanceof JSONArray && ((JSONArray) content).length() > 0;
    }

    private String jsonValueAsText(Object value) {
        if (value == null || value == JSONObject.NULL) return "";
        return value instanceof String ? (String) value : String.valueOf(value);
    }

    private JSONArray convertResponsesInput(JSONArray messages) throws JSONException {
        JSONArray input = new JSONArray();
        if (messages == null) return input;

        for (int index = 0; index < messages.length(); index += 1) {
            JSONObject source = messages.optJSONObject(index);
            if (source == null) continue;
            String role = source.optString("role", "user");
            Object rawContent = source.has("content") ? source.get("content") : JSONObject.NULL;
            Object content = convertResponsesInputContent(rawContent);

            if ("tool".equals(role)) {
                String callId = source.optString("tool_call_id", "").trim();
                if (!callId.isEmpty()) {
                    JSONObject outputItem = new JSONObject();
                    outputItem.put("type", "function_call_output");
                    outputItem.put("call_id", callId);
                    outputItem.put("output", jsonValueAsText(rawContent));
                    input.put(outputItem);
                }
                continue;
            }

            if ("assistant".equals(role)) {
                JSONArray reasoningItems = source.optJSONArray("responses_reasoning_items");
                if (reasoningItems != null) {
                    for (int reasoningIndex = 0; reasoningIndex < reasoningItems.length(); reasoningIndex += 1) {
                        JSONObject reasoningItem = reasoningItems.optJSONObject(reasoningIndex);
                        if (reasoningItem != null && "reasoning".equals(reasoningItem.optString("type", ""))) {
                            input.put(new JSONObject(reasoningItem.toString()));
                        }
                    }
                }
                if (hasResponsesMessageContent(content)) {
                    JSONObject assistantMessage = new JSONObject();
                    assistantMessage.put("role", "assistant");
                    assistantMessage.put("content", content);
                    input.put(assistantMessage);
                }
                JSONArray toolCalls = source.optJSONArray("tool_calls");
                if (toolCalls != null) {
                    for (int toolIndex = 0; toolIndex < toolCalls.length(); toolIndex += 1) {
                        JSONObject toolCall = toolCalls.optJSONObject(toolIndex);
                        JSONObject function = toolCall == null ? null : toolCall.optJSONObject("function");
                        if (function == null) continue;
                        String callId = toolCall.optString("id", "").trim();
                        String name = function.optString("name", "").trim();
                        if (callId.isEmpty() || name.isEmpty()) continue;
                        JSONObject callItem = new JSONObject();
                        callItem.put("type", "function_call");
                        callItem.put("call_id", callId);
                        callItem.put("name", name);
                        callItem.put("arguments", jsonValueAsText(function.opt("arguments")));
                        input.put(callItem);
                    }
                }
                continue;
            }

            if (hasResponsesMessageContent(content)) {
                JSONObject inputMessage = new JSONObject();
                inputMessage.put(
                        "role",
                        "system".equals(role) || "developer".equals(role) ? role : "user"
                );
                inputMessage.put("content", content);
                input.put(inputMessage);
            }
        }
        return input;
    }

    private JSONArray convertResponsesTools(JSONArray sourceTools) throws JSONException {
        if (sourceTools == null) return null;
        JSONArray tools = new JSONArray();
        for (int index = 0; index < sourceTools.length(); index += 1) {
            JSONObject source = sourceTools.optJSONObject(index);
            if (source == null) continue;
            JSONObject function = "function".equals(source.optString("type", ""))
                    ? source.optJSONObject("function")
                    : null;
            if (function == null) {
                tools.put(new JSONObject(source.toString()));
                continue;
            }
            String name = function.optString("name", "").trim();
            if (name.isEmpty()) continue;
            JSONObject tool = new JSONObject();
            tool.put("type", "function");
            tool.put("name", name);
            if (function.has("description")) tool.put("description", function.get("description"));
            if (function.has("parameters")) tool.put("parameters", function.get("parameters"));
            tool.put("strict", function.optBoolean("strict", false));
            tools.put(tool);
        }
        return tools;
    }

    private Object convertResponsesToolChoice(Object rawToolChoice) throws JSONException {
        if (!(rawToolChoice instanceof JSONObject)) return rawToolChoice;
        JSONObject source = (JSONObject) rawToolChoice;
        if (!"function".equals(source.optString("type", ""))) return rawToolChoice;
        JSONObject function = source.optJSONObject("function");
        String name = function == null
                ? source.optString("name", "")
                : function.optString("name", "");
        if (name.isEmpty()) return rawToolChoice;
        JSONObject toolChoice = new JSONObject();
        toolChoice.put("type", "function");
        toolChoice.put("name", name);
        return toolChoice;
    }

    private JSONObject buildResponsesApiRequest(JSONObject chatRequest) throws JSONException {
        JSONObject request = new JSONObject();
        copyJsonFields(chatRequest, request, new String[]{
                "background", "context_management", "conversation", "include", "instructions",
                "max_tool_calls", "metadata", "model", "moderation", "parallel_tool_calls",
                "previous_response_id", "prompt", "prompt_cache_key", "prompt_cache_options",
                "prompt_cache_retention", "safety_identifier", "service_tier", "store", "stream",
                "temperature", "top_logprobs", "top_p", "truncation", "user"
        });

        request.put(
                "input",
                chatRequest.has("input")
                        ? chatRequest.get("input")
                        : convertResponsesInput(chatRequest.optJSONArray("messages"))
        );

        for (String maxTokensKey : new String[]{
                "max_output_tokens", "max_completion_tokens", "max_tokens"
        }) {
            if (chatRequest.has(maxTokensKey)) {
                request.put("max_output_tokens", chatRequest.get(maxTokensKey));
                break;
            }
        }

        JSONArray tools = convertResponsesTools(
                chatRequest.optJSONArray("tools") != null
                        ? chatRequest.optJSONArray("tools")
                        : chatRequest.optJSONArray("functions")
        );
        if (tools != null) request.put("tools", tools);

        Object rawToolChoice = chatRequest.has("tool_choice")
                ? chatRequest.get("tool_choice")
                : chatRequest.opt("function_call");
        if (rawToolChoice != null) {
            request.put("tool_choice", convertResponsesToolChoice(rawToolChoice));
        }

        JSONObject text = chatRequest.optJSONObject("text") == null
                ? new JSONObject()
                : new JSONObject(chatRequest.optJSONObject("text").toString());
        JSONObject responseFormat = chatRequest.optJSONObject("response_format");
        if (responseFormat != null) {
            String type = responseFormat.optString("type", "");
            JSONObject format = null;
            if ("json_schema".equals(type) && responseFormat.optJSONObject("json_schema") != null) {
                format = new JSONObject(responseFormat.optJSONObject("json_schema").toString());
                format.put("type", "json_schema");
            } else if ("json_object".equals(type) || "text".equals(type)) {
                format = new JSONObject();
                format.put("type", type);
            }
            if (format != null) text.put("format", format);
        }
        if (chatRequest.has("verbosity")) text.put("verbosity", chatRequest.get("verbosity"));
        if (text.length() > 0) request.put("text", text);

        JSONObject reasoning = chatRequest.optJSONObject("reasoning") == null
                ? new JSONObject()
                : new JSONObject(chatRequest.optJSONObject("reasoning").toString());
        if (reasoning.optBoolean("enabled", true) == false && !reasoning.has("effort")) {
            reasoning.put("effort", "none");
        }
        reasoning.remove("enabled");
        if (chatRequest.has("reasoning_effort")) {
            reasoning.put("effort", chatRequest.get("reasoning_effort"));
        }
        if (
                reasoning.has("effort")
                        && !"none".equals(reasoning.optString("effort", ""))
                        && !reasoning.has("summary")
        ) {
            reasoning.put("summary", "auto");
        }
        if (reasoning.length() > 0) request.put("reasoning", reasoning);

        JSONObject streamOptions = chatRequest.optJSONObject("stream_options");
        if (streamOptions != null && streamOptions.has("include_obfuscation")) {
            JSONObject responsesStreamOptions = new JSONObject();
            responsesStreamOptions.put(
                    "include_obfuscation",
                    streamOptions.get("include_obfuscation")
            );
            request.put("stream_options", responsesStreamOptions);
        }
        return request;
    }

    private void proxyPiChat(
            OutputStream output,
            ProviderTarget target,
            JSONObject body
    ) throws IOException, JSONException {
        JSONObject requestBody = body.optJSONObject("request");
        if (requestBody == null) {
            sendJson(output, 400, jsonError("缺少 request"));
            return;
        }

        String runId = body.optString("runId", "").trim();
        if (runId.isEmpty()) runId = "android-pi-" + System.nanoTime();
        JSONObject streamingRequest = new JSONObject(requestBody.toString());
        PiSessionState state = getPiSessionState(body);
        if (state.compactedContext != null && !"replace".equals(body.optString("piHistoryMode"))) {
            streamingRequest.put("messages", state.compactedContext.apply(streamingRequest.optJSONArray("messages")));
        }
        streamingRequest.put("stream", true);
        JSONObject providerRequest = "responses".equals(target.apiType)
                ? buildResponsesApiRequest(streamingRequest)
                : streamingRequest;
        String endpoint = "responses".equals(target.apiType)
                ? "/responses"
                : "/chat/completions";

        HttpURLConnection connection = openConnection(
                target.apiBaseUrl + endpoint,
                target.apiKey,
                "text/event-stream"
        );
        connection.setReadTimeout(0);
        connection.setRequestMethod("POST");
        connection.setDoOutput(true);
        byte[] requestBytes = providerRequest.toString().getBytes(StandardCharsets.UTF_8);
        connection.setFixedLengthStreamingMode(requestBytes.length);
        try (OutputStream upstreamOutput = connection.getOutputStream()) {
            upstreamOutput.write(requestBytes);
        }

        activePiRuns.put(runId, connection);
        try {
            int status = connection.getResponseCode();
            if (status < 200 || status >= 300) {
                sendBytes(
                        output,
                        status,
                        "application/json;charset=utf-8",
                        readConnectionBody(connection, status)
                );
                return;
            }

            state.estimatedTokens = Math.max(1, streamingRequest.toString().length() / 4L);
            long requestedContextWindow = body.optLong("contextWindow", 128000L);
            state.contextWindow = requestedContextWindow > 0 ? requestedContextWindow : 128000L;

            writeHead(output, 200, "text/event-stream;charset=utf-8", -1);
            JSONObject runStart = new JSONObject();
            runStart.put("type", "run_start");
            runStart.put("runId", runId);
            runStart.put("sessionId", body.optString("sessionId", runId));
            runStart.put("kernel", PI_KERNEL_ID);
            runStart.put("kernelMode", "android-compatible");
            JSONObject compaction = new JSONObject();
            compaction.put("engine", "android-pi-session");
            compaction.put("enabled", state.autoCompactionEnabled);
            runStart.put("compaction", compaction);
            runStart.put("nativeTools", new JSONArray());
            JSONObject mcp = new JSONObject();
            mcp.put("enabled", false);
            runStart.put("mcp", mcp);
            writePiSse(output, wrapPiEvent(runStart));

            String contentType = connection.getContentType();
            boolean upstreamIsEventStream = contentType != null
                    && contentType.toLowerCase(Locale.US).contains("text/event-stream");
            try (InputStream upstreamInput = connection.getInputStream()) {
                if (upstreamIsEventStream) {
                    byte[] buffer = new byte[8192];
                    int count;
                    while ((count = upstreamInput.read(buffer)) != -1) {
                        output.write(buffer, 0, count);
                        output.flush();
                    }
                } else {
                    byte[] responseBody = readAll(upstreamInput);
                    writePiSse(output, new String(responseBody, StandardCharsets.UTF_8));
                }
            }

            JSONObject usage = new JSONObject();
            usage.put("type", "context_usage");
            usage.put("runId", runId);
            usage.put("usage", state.contextUsage());
            writePiSse(output, wrapPiEvent(usage));
            writePiSse(output, "[DONE]");
        } finally {
            activePiRuns.remove(runId, connection);
            connection.disconnect();
        }
    }

    private JSONObject wrapPiEvent(JSONObject event) throws JSONException {
        JSONObject payload = new JSONObject();
        payload.put("pi", event);
        return payload;
    }

    private void writePiSse(OutputStream output, Object payload) throws IOException {
        String serialized = payload instanceof String
                ? (String) payload
                : String.valueOf(payload);
        output.write(("data: " + serialized + "\n\n").getBytes(StandardCharsets.UTF_8));
        output.flush();
    }

    private void handlePocketTts(OutputStream output, JSONObject body) throws IOException {
        String apiUrl = body.optString("apiUrl", "").trim().replaceAll("/+$", "").replaceAll("(?i)/(v1/(voices|audio/speech)|tts|voices|presets|docs|health)$", "");
        if (!apiUrl.isEmpty() && !apiUrl.matches("(?i)^[a-z][a-z0-9+.-]*://.*")) {
            apiUrl = "http://" + apiUrl;
        }
        if (apiUrl.isEmpty() || !apiUrl.matches("(?i)^https?://.+")) {
            sendJson(output, 400, jsonError("TTS API 地址无效。"));
            return;
        }

        String action = body.optString("action", "").trim();
        String targetUrl;
        String method;
        String accept;
        int readTimeoutMs = 120000;
        byte[] payloadBytes = null;
        if ("voices".equals(action)) {
            targetUrl = apiUrl + "/voices";
            method = "GET";
            accept = "application/json";
            readTimeoutMs = 30000;
        } else if ("set_gpt_weights".equals(action) || "set_sovits_weights".equals(action)) {
            String weightsPath = body.optString("weightsPath", "").trim();
            if (weightsPath.isEmpty()) {
                sendJson(output, 400, jsonError("缺少模型权重路径。"));
                return;
            }
            targetUrl = apiUrl + "/" + action + "?weights_path=" + URLEncoder.encode(weightsPath, "UTF-8");
            method = "GET";
            accept = "application/json";
        } else if ("tts".equals(action)) {
            JSONObject payload = body.optJSONObject("payload");
            if (payload == null) {
                sendJson(output, 400, jsonError("缺少 TTS 合成参数。"));
                return;
            }
            targetUrl = apiUrl + "/tts";
            method = "POST";
            accept = "audio/wav";
            readTimeoutMs = 600000;
            payloadBytes = payload.toString().getBytes(StandardCharsets.UTF_8);
        } else {
            sendJson(output, 400, jsonError("不支持的 TTS 操作。"));
            return;
        }

        HttpURLConnection connection = openConnection(targetUrl, "", accept);
        connection.setReadTimeout(readTimeoutMs);
        connection.setRequestMethod(method);
        if (payloadBytes != null) {
            connection.setDoOutput(true);
            connection.setFixedLengthStreamingMode(payloadBytes.length);
            try (OutputStream upstreamOutput = connection.getOutputStream()) {
                upstreamOutput.write(payloadBytes);
            }
        }
        try {
            int status = connection.getResponseCode();
            byte[] responseBody = readConnectionBody(connection, status);
            if (status < 200 || status >= 300) {
                String detail = new String(responseBody, StandardCharsets.UTF_8);
                try {
                    JSONObject parsedErr = new JSONObject(detail);
                    String errMsg = parsedErr.optString("detail", parsedErr.optString("error", "")).trim();
                    if (!errMsg.isEmpty()) detail = errMsg;
                } catch (JSONException ignored) {
                    if (detail.length() > 300) detail = detail.substring(0, 300);
                }
                sendJson(output, status, jsonError("TTS HTTP " + status + ": " + detail));
                return;
            }
            if ("voices".equals(action)) {
                sendBytes(output, 200, "application/json;charset=utf-8", responseBody);
                return;
            }
            if ("tts".equals(action)) {
                String contentType = connection.getContentType();
                if (contentType == null || contentType.trim().isEmpty()) contentType = "audio/wav";
                if (responseBody.length == 0 || contentType.toLowerCase(Locale.ROOT).matches(".*(json|text/|html).*")) {
                    String preview = new String(responseBody, StandardCharsets.UTF_8);
                    if (preview.length() > 200) preview = preview.substring(0, 200);
                    sendJson(output, 502, jsonError(responseBody.length == 0 ? "服务端返回了空音频。" : "服务端未返回音频：" + preview));
                    return;
                }
                sendBytes(output, 200, contentType, responseBody);
                return;
            }
            sendJson(output, 200, new JSONObject().put("ok", true));
        } catch (JSONException error) {
            sendJson(output, 500, jsonError(error.getMessage()));
        } finally {
            connection.disconnect();
        }
    }

    private void proxyJson(
            OutputStream output,
            String url,
            String apiKey,
            String method,
            JSONObject body
    ) throws IOException {
        proxyJson(output, url, apiKey, method, body, 120000);
    }

    private void proxyJson(
            OutputStream output,
            String url,
            String apiKey,
            String method,
            JSONObject body,
            int readTimeoutMs
    ) throws IOException {
        HttpURLConnection connection = openConnection(url, apiKey, body == null ? "application/json" : "application/json");
        connection.setReadTimeout(readTimeoutMs);
        connection.setRequestMethod(method);
        if (body != null) {
            connection.setDoOutput(true);
            byte[] bodyBytes = body.toString().getBytes(StandardCharsets.UTF_8);
            connection.setFixedLengthStreamingMode(bodyBytes.length);
            try (OutputStream upstreamOutput = connection.getOutputStream()) {
                upstreamOutput.write(bodyBytes);
            }
        }

        int status = connection.getResponseCode();
        byte[] responseBody = readConnectionBody(connection, status);
        String contentType = connection.getContentType();
        if (contentType == null || contentType.trim().isEmpty()) {
            contentType = "application/json;charset=utf-8";
        }
        sendBytes(output, status, contentType, responseBody);
        connection.disconnect();
    }

    private void proxyStream(
            OutputStream output,
            String url,
            String apiKey,
            JSONObject body
    ) throws IOException {
        HttpURLConnection connection = openConnection(url, apiKey, "text/event-stream");
        connection.setReadTimeout(0);
        connection.setRequestMethod("POST");
        connection.setDoOutput(true);
        byte[] bodyBytes = body.toString().getBytes(StandardCharsets.UTF_8);
        connection.setFixedLengthStreamingMode(bodyBytes.length);
        try (OutputStream upstreamOutput = connection.getOutputStream()) {
            upstreamOutput.write(bodyBytes);
        }

        int status = connection.getResponseCode();
        if (status < 200 || status >= 300) {
            sendBytes(output, status, "application/json;charset=utf-8", readConnectionBody(connection, status));
            connection.disconnect();
            return;
        }

        String contentType = connection.getContentType();
        if (contentType == null || contentType.trim().isEmpty()) {
            contentType = "text/event-stream;charset=utf-8";
        }

        writeHead(output, status, contentType, -1);
        output.flush();
        try (InputStream upstreamInput = connection.getInputStream()) {
            byte[] buffer = new byte[8192];
            int count;
            while ((count = upstreamInput.read(buffer)) != -1) {
                output.write(buffer, 0, count);
                output.flush();
            }
        } finally {
            connection.disconnect();
        }
    }

    private HttpURLConnection openConnection(String url, String apiKey, String accept) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        connection.setConnectTimeout(30000);
        connection.setReadTimeout(120000);
        connection.setRequestProperty("Accept", accept);
        connection.setRequestProperty("Content-Type", "application/json");
        if (apiKey != null && !apiKey.isEmpty()) {
            connection.setRequestProperty("Authorization", "Bearer " + apiKey);
        }
        return connection;
    }

    private byte[] readConnectionBody(HttpURLConnection connection, int status) throws IOException {
        InputStream stream = status >= 200 && status < 400
                ? connection.getInputStream()
                : connection.getErrorStream();
        if (stream == null) return new byte[0];
        try (InputStream closeable = stream) {
            return readAll(closeable);
        }
    }

    private void serveStatic(String path, OutputStream output) throws IOException {
        String assetPath = path.equals("/") ? "index.html" : stripLeadingSlash(path);
        if (assetPath.contains("..")) {
            sendBytes(output, 403, "text/plain;charset=utf-8", "Forbidden".getBytes(StandardCharsets.UTF_8));
            return;
        }

        try {
            sendAsset(output, assetPath);
        } catch (IOException missingAsset) {
            sendAsset(output, "index.html");
        }
    }

    private void sendAsset(OutputStream output, String assetPath) throws IOException {
        AssetManager assets = context.getAssets();
        try (InputStream input = assets.open("www/" + assetPath)) {
            sendBytes(output, 200, mimeType(assetPath), readAll(input));
        }
    }

    private String stripLeadingSlash(String value) {
        return value.startsWith("/") ? value.substring(1) : value;
    }

    private String mimeType(String path) {
        String lower = path.toLowerCase(Locale.US);
        if (lower.endsWith(".html")) return "text/html;charset=utf-8";
        if (lower.endsWith(".js")) return "text/javascript;charset=utf-8";
        if (lower.endsWith(".css")) return "text/css;charset=utf-8";
        if (lower.endsWith(".json")) return "application/json;charset=utf-8";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".gif")) return "image/gif";
        if (lower.endsWith(".bmp")) return "image/bmp";
        if (lower.endsWith(".apng")) return "image/apng";
        if (lower.endsWith(".avif")) return "image/avif";
        if (lower.endsWith(".heic")) return "image/heic";
        if (lower.endsWith(".heif")) return "image/heif";
        if (lower.endsWith(".tif") || lower.endsWith(".tiff")) return "image/tiff";
        if (lower.endsWith(".ico")) return "image/x-icon";
        return "application/octet-stream";
    }

    private JSONObject parseJson(byte[] bytes) throws JSONException {
        if (bytes == null || bytes.length == 0) return new JSONObject();
        return new JSONObject(new String(bytes, StandardCharsets.UTF_8));
    }

    private JSONObject jsonError(String message) {
        JSONObject payload = new JSONObject();
        try {
            payload.put("error", message == null ? "Internal server error" : message);
        } catch (JSONException ignored) {
        }
        return payload;
    }

    private void sendJson(OutputStream output, int status, JSONObject payload) throws IOException {
        sendBytes(
                output,
                status,
                "application/json;charset=utf-8",
                payload.toString().getBytes(StandardCharsets.UTF_8)
        );
    }

    private void sendBytes(OutputStream output, int status, String contentType, byte[] body) throws IOException {
        writeHead(output, status, contentType, body.length);
        output.write(body);
    }

    private void writeHead(OutputStream output, int status, String contentType, long contentLength) throws IOException {
        StringBuilder headers = new StringBuilder();
        headers.append("HTTP/1.1 ").append(status).append(' ').append(reason(status)).append("\r\n");
        headers.append("Content-Type: ").append(contentType).append("\r\n");
        headers.append("Cache-Control: no-store\r\n");
        headers.append("Connection: close\r\n");
        if (contentLength >= 0) {
            headers.append("Content-Length: ").append(contentLength).append("\r\n");
        }
        headers.append("\r\n");
        output.write(headers.toString().getBytes(StandardCharsets.UTF_8));
    }

    private String reason(int status) {
        switch (status) {
            case 200:
                return "OK";
            case 400:
                return "Bad Request";
            case 403:
                return "Forbidden";
            case 404:
                return "Not Found";
            case 405:
                return "Method Not Allowed";
            default:
                return status >= 500 ? "Internal Server Error" : "Status";
        }
    }

    private static byte[] readAll(InputStream input) throws IOException {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        int count;
        while ((count = input.read(buffer)) != -1) {
            output.write(buffer, 0, count);
        }
        return output.toByteArray();
    }

    private static final class TrackingOutputStream extends OutputStream {
        private final OutputStream delegate;
        private boolean written;

        TrackingOutputStream(OutputStream delegate) {
            this.delegate = delegate;
        }

        boolean hasWritten() {
            return written;
        }

        @Override
        public void write(int b) throws IOException {
            written = true;
            delegate.write(b);
        }

        @Override
        public void write(byte[] b, int off, int len) throws IOException {
            if (len > 0) written = true;
            delegate.write(b, off, len);
        }

        @Override
        public void flush() throws IOException {
            delegate.flush();
        }

        @Override
        public void close() throws IOException {
            delegate.close();
        }
    }

    private static final class Request {
        final String method;
        final String path;
        final String target;
        final Map<String, String> headers;
        final long contentLength;
        final byte[] body;

        Request(
                String method,
                String path,
                String target,
                Map<String, String> headers,
                long contentLength,
                byte[] body
        ) {
            this.method = method;
            this.path = path;
            this.target = target;
            this.headers = headers;
            this.contentLength = contentLength;
            this.body = body;
        }

        Request withBody(byte[] nextBody) {
            return new Request(method, path, target, headers, contentLength, nextBody);
        }
    }

    private static final class CompleteBackupMetadata {
        final String exportedAt;
        final int version;
        final File localStorageFile;
        final JSONObject restoredCounts;

        CompleteBackupMetadata(String exportedAt, int version, File localStorageFile, JSONObject restoredCounts) {
            this.exportedAt = exportedAt;
            this.version = version;
            this.localStorageFile = localStorageFile;
            this.restoredCounts = restoredCounts;
        }
    }

    private static final class CompleteBackupImportException extends IOException {
        final boolean dataCleared;

        CompleteBackupImportException(String message, Throwable cause) {
            super(message, cause);
            this.dataCleared = true;
        }
    }

    private static final class ProviderTarget {
        final String apiBaseUrl;
        final String apiKey;
        final String apiType;

        ProviderTarget(String apiBaseUrl, String apiKey, String apiType) {
            this.apiBaseUrl = apiBaseUrl;
            this.apiKey = apiKey;
            this.apiType = apiType;
        }
    }

    private static final class PiSessionState {
        volatile boolean autoCompactionEnabled = true;
        volatile long estimatedTokens;
        volatile long contextWindow = 128000L;
        volatile int compactionCount;
        volatile PiContextSnapshot compactedContext;

        JSONObject contextUsage() throws JSONException {
            JSONObject usage = new JSONObject();
            usage.put("tokens", estimatedTokens);
            usage.put("contextWindow", contextWindow);
            usage.put(
                    "percent",
                    contextWindow > 0 ? (estimatedTokens * 100.0d) / contextWindow : JSONObject.NULL
            );
            usage.put("compactionCount", compactionCount);
            return usage;
        }
    }
}
