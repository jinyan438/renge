package com.renge.agentlab;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;

/** Android's Pi compatibility layer has no Node runtime. Keep file-tool drafts
 * isolated from live workspace files, using the same read/edit/write contract. */
final class PiFileToolSnapshot {
    private static final long MAX_SAFE_INTEGER = 9007199254740991L;

    private static JSONObject text(String value) throws JSONException {
        return new JSONObject().put("content", new JSONArray().put(new JSONObject().put("type", "text").put("text", value)));
    }

    private static int countTextLines(String content) {
        if (content.isEmpty()) return 0;
        int lines = 1;
        int index = -1;
        while ((index = content.indexOf('\n', index + 1)) != -1) {
            lines += 1;
        }
        return lines;
    }

    private static String resolveWritePath(JSONObject args) throws IOException {
        Object rawPath = args.opt("path");
        if (!(rawPath instanceof String) || ((String) rawPath).trim().isEmpty()) {
            Object filePath = args.opt("file_path");
            if (filePath instanceof String && !((String) filePath).trim().isEmpty()) {
                rawPath = filePath;
            } else {
                Object camelPath = args.opt("filePath");
                if (camelPath instanceof String && !((String) camelPath).trim().isEmpty()) {
                    rawPath = camelPath;
                }
            }
        }
        if (!(rawPath instanceof String) || ((String) rawPath).trim().isEmpty()) {
            throw new IOException("请使用 Markdown 相对路径。");
        }
        return ((String) rawPath).replace('\\', '/');
    }

    private static void validatePath(String path) throws IOException {
        if (path.length() > 240 || !path.toLowerCase(Locale.ROOT).endsWith(".md")) {
            throw new IOException("请使用 Markdown 相对路径。");
        }
        for (String part : path.split("/", -1)) {
            if (part.isEmpty() || part.equals(".") || part.equals("..") || part.matches(".*[\\x00-\\x1f<>:\"|?*].*")
                    || part.endsWith(".") || part.endsWith(" ") || part.matches("(?i)(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\\..*)?")) {
                throw new IOException("路径不能越出记忆目录。");
            }
        }
    }

    private static String normalizeWriteMode(JSONObject args) throws IOException {
        Object rawMode = args.opt("mode");
        if (rawMode == null || rawMode == JSONObject.NULL) {
            rawMode = args.opt("operation");
        }
        if ((rawMode == null || rawMode == JSONObject.NULL) && args.opt("append") instanceof Boolean) {
            return (Boolean) args.opt("append") ? "append" : "overwrite";
        }
        if (rawMode == null || rawMode == JSONObject.NULL) {
            return "overwrite";
        }
        if (!(rawMode instanceof String)) {
            throw new IOException("write.mode 必须是 overwrite 或 append。");
        }
        String trimmed = ((String) rawMode).trim().toLowerCase(Locale.ROOT);
        if (trimmed.isEmpty() || "write".equals(trimmed) || "create".equals(trimmed) || "replace".equals(trimmed)) {
            return "overwrite";
        }
        if (!"overwrite".equals(trimmed) && !"append".equals(trimmed)) {
            throw new IOException("write.mode 必须是 overwrite 或 append。");
        }
        return trimmed;
    }

    private static Long parseExpectedBytes(JSONObject args) throws IOException {
        Object raw = args.opt("expected_bytes");
        if (raw == null || raw == JSONObject.NULL || "".equals(raw)) {
            return null;
        }
        if (raw instanceof Integer || raw instanceof Long || raw instanceof Short || raw instanceof Byte) {
            long value = ((Number) raw).longValue();
            if (value < 0 || value > MAX_SAFE_INTEGER) {
                throw new IOException("write.expected_bytes 必须是非负整数。");
            }
            return value;
        }
        if (raw instanceof Number) {
            double value = ((Number) raw).doubleValue();
            if (!Double.isFinite(value) || value < 0 || value != Math.floor(value) || value > MAX_SAFE_INTEGER) {
                throw new IOException("write.expected_bytes 必须是非负整数。");
            }
            if (raw instanceof java.math.BigDecimal && ((java.math.BigDecimal) raw).stripTrailingZeros().scale() > 0) {
                throw new IOException("write.expected_bytes 必须是非负整数。");
            }
            return (long) value;
        }
        if (raw instanceof String) {
            String trimmed = ((String) raw).trim();
            if (trimmed.matches("^\\d+$")) {
                try {
                    long value = Long.parseLong(trimmed);
                    if (value >= 0 && value <= MAX_SAFE_INTEGER) {
                        return value;
                    }
                } catch (NumberFormatException ignored) {
                }
            }
        }
        throw new IOException("write.expected_bytes 必须是非负整数。");
    }

    static JSONObject execute(JSONObject body) throws IOException, JSONException {
        String name = body.getString("name");
        JSONObject args = body.getJSONObject("args");
        String path = "write".equals(name) ? resolveWritePath(args) : args.getString("path").replace('\\', '/');
        validatePath(path);
        String source = body.isNull("content") ? null : body.getString("content");
        if ("read".equals(name)) {
            if (source == null) throw new IOException("文件不存在。");
            String[] lines = source.split("\n", -1);
            int start = Math.max(1, args.optInt("offset", 1));
            if (start > lines.length) throw new IOException("Offset is beyond end of file");
            int end = Math.min(lines.length, start - 1 + Math.max(1, Math.min(300, args.optInt("limit", 200))));
            StringBuilder content = new StringBuilder();
            for (int i = start - 1; i < end; i++) { if (i > start - 1) content.append('\n'); content.append(lines[i]); }
            if (end < lines.length) content.append("\n\n[").append(lines.length - end).append(" more lines in file. Use offset=").append(end + 1).append(" to continue.]");
            return new JSONObject().put("result", text(content.toString()));
        }
        if ("edit".equals(name)) {
            if (source == null) throw new IOException("文件不存在。");
            boolean bom = source.startsWith("\ufeff"), crlf = source.contains("\r\n");
            String original = (bom ? source.substring(1) : source).replace("\r\n", "\n");
            // Match Pi's prepareArguments: normalize model argument variants
            // before applying the same precise-edit contract.
            Object rawEdits = args.opt("edits");
            if (rawEdits instanceof String) {
                try { rawEdits = new org.json.JSONTokener((String) rawEdits).nextValue(); }
                catch (JSONException ignored) { }
            }
            JSONArray edits = rawEdits instanceof JSONArray ? new JSONArray(rawEdits.toString()) : new JSONArray();
            if (rawEdits instanceof JSONObject) edits.put(rawEdits);
            if (args.opt("oldText") instanceof String && args.opt("newText") instanceof String) {
                edits.put(new JSONObject().put("oldText", args.getString("oldText")).put("newText", args.getString("newText")));
            }
            if (edits.length() == 0) throw new IOException("edits must contain at least one replacement");
            List<int[]> ranges = new ArrayList<>();
            for (int i = 0; i < edits.length(); i++) {
                String old = edits.getJSONObject(i).getString("oldText").replace("\r\n", "\n");
                int at = original.indexOf(old);
                if (old.isEmpty() || at < 0 || original.indexOf(old, at + 1) >= 0) throw new IOException("oldText 必须在原文件中恰好出现一次。");
                ranges.add(new int[]{at, at + old.length(), i});
            }
            ranges.sort(Comparator.comparingInt(range -> range[0]));
            StringBuilder content = new StringBuilder(); int cursor = 0;
            for (int[] range : ranges) {
                if (range[0] < cursor) throw new IOException("edits 不能重叠。");
                content.append(original, cursor, range[0]).append(edits.getJSONObject(range[2]).getString("newText").replace("\r\n", "\n"));
                cursor = range[1];
            }
            content.append(original.substring(cursor));
            String updated = (bom ? "\ufeff" : "") + (crlf ? content.toString().replace("\n", "\r\n") : content.toString());
            return new JSONObject().put("content", updated).put("result", text("Successfully replaced " + edits.length() + " block(s) in " + path + "."));
        }
        if (!"write".equals(name)) throw new IOException("不支持的文件工具。");
        Object rawContent = args.opt("content");
        if (!(rawContent instanceof String)) throw new IOException("write.content 必须是字符串。");
        String chunk = (String) rawContent;
        String mode = normalizeWriteMode(args);
        Long expected = "overwrite".equals(mode) ? null : parseExpectedBytes(args);
        boolean applied = false;
        String updated;
        if ("overwrite".equals(mode)) {
            applied = source != null && chunk.equals(source);
            updated = chunk;
        } else if (expected == null) {
            updated = source == null ? chunk : source + chunk;
        } else if (source == null) {
            if (expected != 0L) {
                throw new IOException("append 目标不存在（expected_bytes=" + expected + "）；请直接调用 write 写入首块，或省略 expected_bytes。");
            }
            updated = chunk;
        } else {
            int existingSize = source.getBytes(StandardCharsets.UTF_8).length;
            int chunkBytes = chunk.getBytes(StandardCharsets.UTF_8).length;
            applied = existingSize == expected + chunkBytes && (chunkBytes == 0 || source.endsWith(chunk));
            if (!applied && existingSize != expected) {
                throw new IOException("append 偏移不匹配：expected_bytes=" + expected + "，实际文件为 " + existingSize + " 字节。若要继续追加请传入 expected_bytes=" + existingSize + "（或省略 expected_bytes）；若要整体重写请使用默认 overwrite 模式。");
            }
            updated = applied ? source : source + chunk;
        }
        int bytesWritten = chunk.getBytes(StandardCharsets.UTF_8).length;
        int totalBytes = updated.getBytes(StandardCharsets.UTF_8).length;
        int lines = countTextLines(chunk);
        String message;
        if ("overwrite".equals(mode)) {
            message = applied
                    ? "already_applied: " + path + " already has the exact same content (" + lines + " lines, " + totalBytes + " bytes)."
                    : "Wrote " + path + " (" + lines + " lines, " + totalBytes + " bytes).";
        } else {
            message = applied
                    ? "already_applied: appended chunk is already present at the end of " + path + " (total " + totalBytes + " bytes)."
                    : "Appended " + bytesWritten + " bytes to " + path + " (" + lines + " lines added, total " + totalBytes + " bytes).";
        }
        JSONObject details = new JSONObject()
                .put("status", applied ? "already_applied" : "written")
                .put("mode", mode)
                .put("operation", mode)
                .put("path", path)
                .put("bytesWritten", bytesWritten)
                .put("totalBytes", totalBytes)
                .put("lines", lines)
                .put("nextExpectedBytes", totalBytes);
        return new JSONObject().put("content", updated).put("result", text(message).put("details", details));
    }
}
