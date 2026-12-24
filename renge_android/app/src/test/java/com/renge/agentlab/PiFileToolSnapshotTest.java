package com.renge.agentlab;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import java.io.IOException;
import static org.junit.Assert.*;

public class PiFileToolSnapshotTest {
    private JSONObject call(String name, String content, JSONObject args, boolean initialized) throws Exception {
        return PiFileToolSnapshot.execute(new JSONObject().put("name", name).put("content", content == null ? JSONObject.NULL : content)
                .put("args", args).put("initialized", initialized));
    }
    private JSONObject write(String content, String operation, int expected) throws Exception {
        return new JSONObject().put("path", "人物/约定.md").put("content", content).put("operation", operation).put("expected_bytes", expected);
    }
    private JSONObject edit(String oldText, String newText) throws Exception {
        return new JSONObject().put("oldText", oldText).put("newText", newText);
    }

    @Test public void simpleOverwriteAndSameTurnReoverwriteWorkWithoutOperationOrExpectedBytes() throws Exception {
        JSONObject created = call("write", null, new JSONObject().put("path", "世界/虚空界域.md").put("content", "第一行\n第二行"), false);
        assertEquals("第一行\n第二行", created.getString("content"));
        JSONObject createdDetails = created.getJSONObject("result").getJSONObject("details");
        assertEquals("written", createdDetails.getString("status"));
        assertEquals("overwrite", createdDetails.getString("mode"));
        assertEquals("overwrite", createdDetails.getString("operation"));
        assertEquals(2, createdDetails.getInt("lines"));
        int expectedTotal = "第一行\n第二行".getBytes(java.nio.charset.StandardCharsets.UTF_8).length;
        assertEquals(expectedTotal, createdDetails.getInt("bytesWritten"));
        assertEquals(expectedTotal, createdDetails.getInt("totalBytes"));
        assertEquals(expectedTotal, createdDetails.getInt("nextExpectedBytes"));

        JSONObject repeated = call("write", "第一行\n第二行", new JSONObject().put("path", "世界/虚空界域.md").put("content", "第一行\n第二行"), true);
        assertEquals("already_applied", repeated.getJSONObject("result").getJSONObject("details").getString("status"));

        JSONObject rewritten = call("write", "第一行\n第二行", new JSONObject().put("path", "世界/虚空界域.md").put("content", "覆盖内容"), true);
        assertEquals("覆盖内容", rewritten.getString("content"));
        assertEquals("written", rewritten.getJSONObject("result").getJSONObject("details").getString("status"));

        JSONObject empty = call("write", "覆盖内容", new JSONObject().put("path", "世界/虚空界域.md").put("content", ""), true);
        assertEquals("", empty.getString("content"));
        JSONObject emptyDetails = empty.getJSONObject("result").getJSONObject("details");
        assertEquals(0, emptyDetails.getInt("lines"));
        assertEquals(0, emptyDetails.getInt("bytesWritten"));
        assertEquals(0, emptyDetails.getInt("totalBytes"));
        assertEquals(0, emptyDetails.getInt("nextExpectedBytes"));

        JSONObject emptyNew = call("write", null, new JSONObject().put("path", "test.md").put("content", ""), false);
        assertEquals("", emptyNew.getString("content"));
        assertEquals("written", emptyNew.getJSONObject("result").getJSONObject("details").getString("status"));
    }

    @Test public void writeSupportsModeAliasesAndPathFallbacks() throws Exception {
        for (JSONObject args : new JSONObject[]{
                new JSONObject().put("path", "a.md").put("content", "ok").put("mode", "overwrite"),
                new JSONObject().put("path", "a.md").put("content", "ok").put("mode", "create"),
                new JSONObject().put("path", "a.md").put("content", "ok").put("mode", "replace"),
                new JSONObject().put("path", "a.md").put("content", "ok").put("mode", "write"),
                new JSONObject().put("path", "a.md").put("content", "ok").put("mode", "").put("expected_bytes", JSONObject.NULL),
                new JSONObject().put("path", "a.md").put("content", "ok").put("mode", JSONObject.NULL),
                new JSONObject().put("path", "a.md").put("content", "ok").put("operation", "overwrite").put("expected_bytes", 99),
                new JSONObject().put("path", "a.md").put("content", "ok").put("append", false),
                new JSONObject().put("file_path", "a.md").put("content", "ok"),
                new JSONObject().put("filePath", "a.md").put("content", "ok"),
        }) {
            JSONObject res = call("write", null, args, false);
            assertEquals("ok", res.getString("content"));
            assertEquals("overwrite", res.getJSONObject("result").getJSONObject("details").getString("mode"));
            assertEquals("a.md", res.getJSONObject("result").getJSONObject("details").getString("path"));
        }

        JSONObject appendBool = call("write", "前", new JSONObject().put("path", "a.md").put("content", "后").put("append", true), true);
        assertEquals("前后", appendBool.getString("content"));
        assertEquals("append", appendBool.getJSONObject("result").getJSONObject("details").getString("mode"));
    }

    @Test public void chunkedWritesUseUtf8OffsetsAndRetryIsIdempotent() throws Exception {
        JSONObject first = call("write", null, write("铜门", "overwrite", 0), false);
        assertEquals(6, first.getJSONObject("result").getJSONObject("details").getInt("nextExpectedBytes"));
        JSONObject append = write("：黎明开启", "append", 6);
        String updated = call("write", "铜门", append, true).getString("content");
        assertEquals("铜门：黎明开启", updated);
        JSONObject retry = call("write", updated, append, true);
        assertEquals(updated, retry.getString("content"));
        assertEquals("already_applied", retry.getJSONObject("result").getJSONObject("details").getString("status"));

        JSONObject stringOffset = new JSONObject().put("path", "人物/约定.md").put("content", "！").put("mode", "append")
                .put("expected_bytes", String.valueOf(updated.getBytes(java.nio.charset.StandardCharsets.UTF_8).length));
        assertEquals("铜门：黎明开启！", call("write", updated, stringOffset, true).getString("content"));

        JSONObject appendNoOffsetNew = call("write", null, new JSONObject().put("path", "人物/新.md").put("content", "首块").put("mode", "append"), false);
        assertEquals("首块", appendNoOffsetNew.getString("content"));
        JSONObject appendNoOffsetExisting = call("write", "首块", new JSONObject().put("path", "人物/新.md").put("content", "续写").put("mode", "append"), true);
        assertEquals("首块续写", appendNoOffsetExisting.getString("content"));

        JSONObject appendZeroNew = call("write", null, new JSONObject().put("path", "人物/零.md").put("content", "开头").put("mode", "append").put("expected_bytes", 0), false);
        assertEquals("开头", appendZeroNew.getString("content"));

        JSONObject appendZeroEmptyRetry = call("write", "铜门", new JSONObject().put("path", "人物/约定.md").put("content", "").put("mode", "append").put("expected_bytes", 6), true);
        assertEquals("already_applied", appendZeroEmptyRetry.getJSONObject("result").getJSONObject("details").getString("status"));

        try { call("write", null, new JSONObject().put("path", "人物/缺失.md").put("content", "续").put("mode", "append").put("expected_bytes", 6), false); fail(); } catch (IOException expected) { }
        try { call("write", updated, write("追加", "append", 2), true); fail(); } catch (IOException expected) { }
        try { call("write", updated, new JSONObject().put("path", "人物/约定.md").put("content", "x").put("mode", "invalid"), false); fail(); } catch (IOException expected) { }
        try { call("write", updated, new JSONObject().put("path", "人物/约定.md").put("content", "x").put("mode", "append").put("expected_bytes", -1), false); fail(); } catch (IOException expected) { }
        try { call("write", updated, new JSONObject().put("path", "人物/约定.md").put("content", "x").put("mode", "append").put("expected_bytes", 1.5), false); fail(); } catch (IOException expected) { }
        try { call("write", updated, new JSONObject().put("path", "人物/约定.md").put("content", "x").put("mode", "append").put("expected_bytes", "abc"), false); fail(); } catch (IOException expected) { }
        try { call("write", updated, new JSONObject().put("path", "人物/约定.md").put("content", 123), false); fail(); } catch (IOException expected) { }
        try { call("write", null, new JSONObject().put("content", "x"), false); fail(); } catch (IOException expected) { }
        try { call("write", null, new JSONObject().put("path", "   ").put("content", "x"), false); fail(); } catch (IOException expected) { }
    }

    @Test public void editsUseOriginalCoordinatesAndPreserveBomAndCrlf() throws Exception {
        String source = "\ufeff金币：10\r\n位置：港口\r\n装备：银剑";
        JSONObject args = new JSONObject().put("path", "人物.md").put("edits", new JSONArray()
                .put(edit("金币：10", "金币：9")).put(edit("位置：港口", "位置：钟楼")));
        assertEquals("\ufeff金币：9\r\n位置：钟楼\r\n装备：银剑", call("edit", source, args, false).getString("content"));
        args.put("edits", new JSONArray().put(edit("金币：10", "金币：9")).put(edit("金币：1", "重复")));
        try { call("edit", source, args, false); fail(); } catch (IOException expected) { }
    }

    @Test public void laterRoundsAcceptTheCodingAgentsPreparedEditVariants() throws Exception {
        JSONObject single = edit("港口", "钟楼");
        for (Object edits : new Object[]{single, single.toString(), new JSONArray().put(single).toString()}) {
            JSONObject args = new JSONObject().put("path", "人物.md").put("edits", edits);
            assertEquals("位置：钟楼", call("edit", "位置：港口", args, false).getString("content"));
        }
        JSONObject legacy = new JSONObject().put("path", "人物.md").put("oldText", "港口").put("newText", "钟楼");
        assertEquals("位置：钟楼", call("edit", "位置：港口", legacy, false).getString("content"));
    }

    @Test public void readsAreScopedToTheProvidedSnapshot() throws Exception {
        JSONObject args = new JSONObject().put("path", "人物.md").put("offset", 2).put("limit", 1);
        String text = call("read", "第一行\n第二行\n第三行", args, false).getJSONObject("result").getJSONArray("content").getJSONObject(0).getString("text");
        assertTrue(text.startsWith("第二行")); assertTrue(text.contains("offset=3")); assertFalse(text.contains("第一行"));
        for (String path : new String[]{"../外部.md", "/绝对.md", "C:/绝对.md", "a//b.md", "CON.md"}) {
            try { call("read", "秘密", new JSONObject().put("path", path), false); fail(path); } catch (IOException expected) { }
        }
        try { call("powershell", "内容", new JSONObject().put("path", "人物.md"), false); fail(); } catch (IOException expected) { }
    }
}
