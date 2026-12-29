package com.bookscoreideas.sync;

import com.bookscoreideas.support.IntegrationTest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.JsonNode;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * The merge rules for edits sent back from the phone (doc/mobile-app/two-way-marks-sync.md §6, §7):
 * one test per row of the §7 tables, plus finding the book and chapter. Edits are resent to check
 * that a retry gives the same result without applying twice. (Sent on the main port, which the
 * sync-port filter leaves alone; MobileSyncTest covers the sync port itself.)
 */
class MarkSyncServiceTest extends IntegrationTest {

    private static final String URL = "/api/mobile-sync/marks";
    private static final String EXPLANATION = "<p>Habits are the compound interest of self-improvement.</p>";

    @Autowired private JdbcTemplate jdbc;

    private String title;
    private long book;
    private long chapter;

    @BeforeEach
    void bookWithChapters() throws Exception {
        title = "Sync " + System.nanoTime();
        book = postForId("/api/books", Map.of("title", title, "author", "James Clear"));
        chapter = postForId("/api/books/" + book + "/chapters", Map.of("title", "Ch1", "orderIndex", 1));
        postForId("/api/books/" + book + "/chapters", Map.of("title", "Ch2", "orderIndex", 2));
        putJson("/api/chapters/" + chapter + "/explanation", Map.of("content", EXPLANATION));
    }

    // ---------------------------------------------------------------- 7.1 create

    @Test
    void createInsertsThePhonesPassage() throws Exception {
        String uid = UUID.randomUUID().toString();
        Map<String, Object> edit = create(uid, "0", "Ch1");
        edit.put("explanationHash", sha256(EXPLANATION));

        assertResult(sync(edit), uid, "applied");
        assertResult(sync(edit), uid, "applied");

        assertThat(jdbc.queryForList("SELECT CHAPTER_ID FROM EXPLANATION_MARKS WHERE UID = ?", Long.class, uid))
                .containsExactly(chapter);
        Map<String, Object> row = mark(uid);
        assertThat(row.get("SOURCE")).isEqualTo("phone");
        assertThat(row.get("ANCHOR_STALE")).isEqualTo(false);
        assertThat(row.get("NOTE")).isEqualTo("<p>重点</p>");
        assertThat(getJson("/api/chapters/" + chapter + "/marks")).extracting(m -> m.get("quote").asString())
                .containsExactly("compound interest");
    }

    @Test
    void createAgainstAnotherVersionOfTheExplanationIsMarkedStale() throws Exception {
        String uid = UUID.randomUUID().toString();
        Map<String, Object> edit = create(uid, "0", "Ch1");
        edit.put("explanationHash", sha256("<p>an older version</p>"));

        assertResult(sync(edit), uid, "applied");

        assertThat(mark(uid).get("ANCHOR_STALE")).isEqualTo(true);
    }

    @Test
    void createFailsWithoutTheBookTheChapterOrTheQuote() throws Exception {
        Map<String, Object> noBook = create(UUID.randomUUID().toString(), "0", "Ch1");
        noBook.put("book", Map.of("title", "No such book " + System.nanoTime(), "author", ""));
        Map<String, Object> noChapter = create(UUID.randomUUID().toString(), "0", "Gone");
        Map<String, Object> noQuote = create(UUID.randomUUID().toString(), "0", "Ch1");
        noQuote.put("anchor", Map.of("quote", " "));
        Map<String, Object> longQuote = create(UUID.randomUUID().toString(), "0", "Ch1");
        longQuote.put("anchor", Map.of("quote", "q".repeat(10001)));
        Map<String, Object> badUid = create("not-a-uid", "0", "Ch1");
        Map<String, Object> badOp = create(UUID.randomUUID().toString(), "0", "Ch1");
        badOp.put("op", "rename");

        JsonNode results = sync(noBook, noChapter, noQuote, longQuote, badUid, badOp);

        assertThat(results).extracting(r -> r.get("status").asString()).containsOnly("failed");
        assertThat(results.get(0).get("message").asString()).contains("没有这本书");
        assertThat(results.get(1).get("message").asString()).contains("请先同步这本书");
        assertThat(results.get(4).get("uid").asString()).isEqualTo("not-a-uid");
        assertThat(getJson("/api/books/" + book + "/marks")).isEmpty();
    }

    // ---------------------------------------------------------------- §6 book and chapter

    @Test
    void theChapterIsFoundByTitleWhenTheTableOfContentsChanged() throws Exception {
        // The phone has Ch2 at position 1; on this computer a chapter was since inserted before Ch1.
        postForId("/api/books/" + book + "/chapters", Map.of("title", "New", "orderIndex", 0));
        String uid = UUID.randomUUID().toString();
        Map<String, Object> edit = create(uid, "1", "Ch2");
        edit.put("book", Map.of("title", "  " + title.toUpperCase() + " ", "author", "james clear"));

        assertResult(sync(edit), uid, "applied");

        long ch2 = jdbc.queryForObject("SELECT ID FROM CHAPTERS WHERE BOOK_ID = ? AND TITLE = 'Ch2'", Long.class, book);
        assertThat(mark(uid).get("CHAPTER_ID")).isEqualTo(ch2);
    }

    @Test
    void chaptersOfAPartsBookAreKeyedByPartAndChapter() throws Exception {
        String partsTitle = "Parts " + System.nanoTime();
        long parts = postForId("/api/books", Map.of("title", partsTitle, "structureType", "PARTS"));
        long p1 = postForId("/api/books/" + parts + "/parts", Map.of("title", "P1", "orderIndex", 1));
        long p2 = postForId("/api/books/" + parts + "/parts", Map.of("title", "P2", "orderIndex", 2));
        postForId("/api/books/" + parts + "/chapters", Map.of("title", "Intro", "orderIndex", 1, "partId", p1));
        postForId("/api/books/" + parts + "/chapters", Map.of("title", "Intro", "orderIndex", 1, "partId", p2));
        long target = postForId("/api/books/" + parts + "/chapters", Map.of("title", "B", "orderIndex", 2, "partId", p2));
        String byKey = UUID.randomUUID().toString();
        Map<String, Object> b = create(byKey, "1/1", "B");
        b.put("book", Map.of("title", partsTitle));
        Map<String, Object> noPart = create(UUID.randomUUID().toString(), "9/9", "Intro");
        noPart.put("book", Map.of("title", partsTitle));
        String byPart = UUID.randomUUID().toString();
        Map<String, Object> inP2 = create(byPart, "9/9", "Intro");
        inP2.put("book", Map.of("title", partsTitle));
        inP2.put("chapter", Map.of("key", "9/9", "title", "Intro", "partTitle", "P2"));

        JsonNode results = sync(b, noPart, inP2);

        assertThat(results).extracting(r -> r.get("status").asString()).containsExactly("applied", "failed", "applied");
        assertThat(mark(byKey).get("CHAPTER_ID")).isEqualTo(target);
        assertThat(jdbc.queryForObject("SELECT PART_ID FROM CHAPTERS WHERE ID = ?", Long.class,
                mark(byPart).get("CHAPTER_ID"))).isEqualTo(p2);
    }

    // ---------------------------------------------------------------- 7.2 update

    @Test
    void updateToWhatThisComputerAlreadyHas() throws Exception {
        String uid = desktopMark("<p>same</p>");

        assertResult(sync(update(uid, "<p>old</p>", "  <p>same</p> ")), uid, "applied");

        assertThat(mark(uid).get("NOTE")).isEqualTo("<p>same</p>");
    }

    @Test
    void updateWhenThisComputerDidNotChangeTheNote() throws Exception {
        String uid = desktopMark("<p>old</p>");

        assertResult(sync(update(uid, "<p>old</p>", "<p>new</p>")), uid, "applied");
        assertResult(sync(update(uid, "<p>old</p>", "<p>new</p>")), uid, "applied");

        assertThat(mark(uid).get("NOTE")).isEqualTo("<p>new</p>");
    }

    @Test
    void updateWhenBothSidesChangedTheNoteKeepsBoth() throws Exception {
        String uid = desktopMark("<p>desktop</p>");
        Map<String, Object> edit = update(uid, "<p>old</p>", "<p>phone</p>");

        JsonNode first = sync(edit);
        String merged = (String) mark(uid).get("NOTE");
        JsonNode again = sync(edit);

        assertResult(first, uid, "merged");
        assertThat(again).isEqualTo(first);
        assertThat(mark(uid).get("NOTE")).isEqualTo(merged);
        assertThat(merged).matches("(?s)<p>desktop</p>\n\n---\n\n"
                + "\\*—— 手机上的修改（\\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d）——\\*\n\n<p>phone</p>");
    }

    @Test
    void aMergeTooLongForANoteCutsThePhonesPart() throws Exception {
        String uid = desktopMark("d".repeat(9000));

        assertResult(sync(update(uid, "<p>old</p>", "p".repeat(5000))), uid, "merged");

        String note = (String) mark(uid).get("NOTE");
        assertThat(note).hasSize(10000).startsWith("d".repeat(9000)).endsWith("p…（手机内容过长，已截断）");
    }

    @Test
    void updateOfAPassageInRecentlyDeletedRestoresIt() throws Exception {
        String uid = desktopMark("<p>old</p>");
        jdbc.update("UPDATE EXPLANATION_MARKS SET DELETED_AT = CURRENT_TIMESTAMP, DELETED_BY = 'phone' WHERE UID = ?", uid);

        assertResult(sync(update(uid, "<p>old</p>", "<p>new</p>")), uid, "restored");

        assertThat(mark(uid).get("DELETED_AT")).isNull();
        assertThat(mark(uid).get("NOTE")).isEqualTo("<p>new</p>");
    }

    @Test
    void updateOfAPassageDeletedForGoodRebuildsItFromThePhonesCopy() throws Exception {
        String uid = desktopMark("<p>old</p>");
        mockMvc.perform(delete("/api/marks/" + mark(uid).get("ID"))).andExpect(status().isNoContent());
        Map<String, Object> edit = update(uid, "<p>old</p>", "<p>new</p>");
        edit.put("anchor", anchor());

        assertResult(sync(edit), uid, "restored");
        assertResult(sync(edit), uid, "applied");

        assertThat(jdbc.queryForList("SELECT NOTE FROM EXPLANATION_MARKS WHERE UID = ?", String.class, uid))
                .containsExactly("<p>new</p>");
        assertThat(mark(uid).get("CHAPTER_ID")).isEqualTo(chapter);
    }

    // ---------------------------------------------------------------- 7.5 delete

    @Test
    void deleteOfAnUnchangedPassageMovesItToRecentlyDeleted() throws Exception {
        String uid = desktopMark("<p>n</p>");

        assertResult(sync(remove(uid, " <p>n</p>")), uid, "applied");
        assertResult(sync(remove(uid, "<p>n</p>")), uid, "applied");

        assertThat(mark(uid).get("DELETED_AT")).isNotNull();
        assertThat(mark(uid).get("DELETED_BY")).isEqualTo("phone");
        assertThat(getJson("/api/chapters/" + chapter + "/marks")).isEmpty();
    }

    @Test
    void deleteOfAPassageChangedOnThisComputerKeepsIt() throws Exception {
        String uid = desktopMark("<p>edited here</p>");

        assertResult(sync(remove(uid, "<p>n</p>")), uid, "kept");
        assertResult(sync(remove(uid, "<p>n</p>")), uid, "kept");

        assertThat(mark(uid).get("DELETED_AT")).isNull();
    }

    @Test
    void deleteOfAPassageThisComputerNoLongerHasIsDone() throws Exception {
        String unknown = UUID.randomUUID().toString();

        assertResult(sync(remove(unknown, null)), unknown, "applied");

        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM EXPLANATION_MARKS WHERE UID = ?", Integer.class, unknown))
                .isZero();
    }

    // ---------------------------------------------------------------- the request as a whole

    @Test
    void aMalformedRequestIsA400() throws Exception {
        for (String body : List.of("{}", "{\"edits\":null}", "[1]", "not json")) {
            mockMvc.perform(post(URL).contentType(APPLICATION_JSON).content(body))
                    .andExpect(status().isBadRequest());
        }
        List<Map<String, Object>> tooMany = new ArrayList<>();
        for (int i = 0; i < 501; i++) tooMany.add(remove(UUID.randomUUID().toString(), null));
        mockMvc.perform(post(URL).contentType(APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("edits", tooMany))))
                .andExpect(status().isBadRequest());
    }

    // ---------------------------------------------------------------- helpers

    private String desktopMark(String note) throws Exception {
        long id = postForId("/api/chapters/" + chapter + "/marks", Map.of("quote", "compound interest", "note", note));
        return jdbc.queryForObject("SELECT UID FROM EXPLANATION_MARKS WHERE ID = ?", String.class, id);
    }

    private Map<String, Object> create(String uid, String key, String chapterTitle) {
        Map<String, Object> edit = edit(uid, "create");
        edit.put("chapter", Map.of("key", key, "title", chapterTitle));
        edit.put("anchor", anchor());
        edit.put("note", "<p>重点</p>");
        return edit;
    }

    private Map<String, Object> update(String uid, String baseNote, String note) {
        Map<String, Object> edit = edit(uid, "update");
        edit.put("baseNote", baseNote);
        edit.put("note", note);
        return edit;
    }

    private Map<String, Object> remove(String uid, String baseNote) {
        Map<String, Object> edit = edit(uid, "delete");
        edit.put("baseNote", baseNote);
        return edit;
    }

    private Map<String, Object> edit(String uid, String op) {
        Map<String, Object> edit = new HashMap<>();
        edit.put("uid", uid);
        edit.put("op", op);
        edit.put("book", Map.of("title", title, "author", "James Clear"));
        edit.put("chapter", Map.of("key", "0", "title", "Ch1"));
        edit.put("editedAt", "2026-12-29T02:20:00Z");
        return edit;
    }

    private static Map<String, Object> anchor() {
        return Map.of("quote", "compound interest", "prefix", "Habits are the ", "suffix", " of self",
                "startOffset", 15, "endOffset", 32);
    }

    @SafeVarargs
    private JsonNode sync(Map<String, Object>... edits) throws Exception {
        JsonNode results = postJson(URL, Map.of("edits", List.of(edits))).get("results");
        assertThat(results).hasSize(edits.length);
        return results;
    }

    private static void assertResult(JsonNode results, String uid, String status) {
        assertThat(results).hasSize(1);
        assertThat(results.get(0).get("uid").asString()).isEqualTo(uid);
        assertThat(results.get(0).get("status").asString()).as(results.toString()).isEqualTo(status);
    }

    private Map<String, Object> mark(String uid) {
        return jdbc.queryForMap("SELECT * FROM EXPLANATION_MARKS WHERE UID = ?", uid);
    }

    private JsonNode getJson(String url) throws Exception {
        return objectMapper.readTree(mockMvc.perform(get(url)).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
    }

    private static String sha256(String text) throws Exception {
        return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8)));
    }
}
