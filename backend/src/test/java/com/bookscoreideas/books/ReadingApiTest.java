package com.bookscoreideas.books;

import com.bookscoreideas.support.IntegrationTest;
import tools.jackson.databind.JsonNode;
import jakarta.persistence.EntityManagerFactory;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Explanations, reviews, bookmarks, saved passages and favorite chapters (BE-01 ③). */
class ReadingApiTest extends IntegrationTest {

    @Autowired private JdbcTemplate jdbc;
    @Autowired private EntityManagerFactory entityManagerFactory;

    private long book;
    private long chapter;

    @BeforeEach
    void bookWithChapter() throws Exception {
        book = postForId("/api/books", Map.of("title", "Reading " + System.nanoTime(), "author", "Au", "coverUrl", "c.png"));
        chapter = postForId("/api/books/" + book + "/chapters", Map.of("title", "Ch", "orderIndex", 1));
    }

    @Test
    void explanationUpsertReadAndDelete() throws Exception {
        String url = "/api/chapters/" + chapter + "/explanation";
        mockMvc.perform(get(url)).andExpect(status().isNoContent());

        JsonNode saved = putJson(url, Map.of("content", "<p>v1</p>"));
        assertThat(fieldNames(saved)).containsExactlyInAnyOrder("id", "chapterId", "content", "updatedAt");
        assertThat(saved.get("chapterId").asLong()).isEqualTo(chapter);
        assertThat(getJson(url).get("content").asString()).isEqualTo("<p>v1</p>");
        assertThat(getJson("/api/books/" + book + "/explanation-chapter-ids").get(0).asLong()).isEqualTo(chapter);

        jdbc.update("UPDATE chapter_explanations SET updated_at = DATE '2020-01-01' WHERE id = ?", saved.get("id").asLong());
        LocalDateTime before = LocalDateTime.now().truncatedTo(ChronoUnit.MICROS);
        JsonNode updated = putJson(url, Map.of("content", "<p>v2</p>"));
        assertThat(updated.get("id").asLong()).isEqualTo(saved.get("id").asLong());
        // DB-06: a timestamp, not just the day.
        assertThat(LocalDateTime.parse(updated.get("updatedAt").asString())).isBetween(before, LocalDateTime.now());
        assertThat(putJson(url, Map.of()).get("content").asString()).isEmpty();

        putMissing("/api/chapters/999999/explanation", "{\"content\":\"x\"}");

        postForId("/api/chapters/" + chapter + "/marks", Map.of("quote", "q"));
        mockMvc.perform(delete(url)).andExpect(status().isNoContent());
        mockMvc.perform(get(url)).andExpect(status().isNoContent());
        assertThat(getJson("/api/chapters/" + chapter + "/marks")).isEmpty();
        mockMvc.perform(delete(url)).andExpect(status().isNotFound());
    }

    @Test
    void reviewsLifecycleAndBank() throws Exception {
        String url = "/api/books/" + book + "/reviews";
        JsonNode created = postJson(url, Map.of("title", "T", "content", "<p>body</p>"));
        assertThat(fieldNames(created)).containsExactlyInAnyOrder("id", "bookId", "title", "content", "updatedAt");
        long id = created.get("id").asLong();
        postJson(url, Map.of("title", "Empty"));

        jdbc.update("UPDATE book_reviews SET updated_at = DATE '2020-01-01' WHERE id = ?", id);
        LocalDateTime before = LocalDateTime.now().truncatedTo(ChronoUnit.MICROS);
        JsonNode updated = putJson(url + "/" + id, Map.of("title", "T2"));
        assertThat(updated.get("title").asString()).isEqualTo("T2");
        assertThat(updated.get("content").asString()).isEqualTo("<p>body</p>");
        assertThat(LocalDateTime.parse(updated.get("updatedAt").asString())).isBetween(before, LocalDateTime.now());

        JsonNode list = getJson(url);
        assertThat(list).hasSize(2);

        long other = postForId("/api/books", Map.of("title", "Other"));
        putMissing("/api/books/" + other + "/reviews/" + id, "{\"title\":\"x\"}");
        mockMvc.perform(delete("/api/books/" + other + "/reviews/" + id)).andExpect(status().isNotFound());

        JsonNode bank = getJson("/api/reviews");
        JsonNode entry = find(bank, id);
        assertThat(fieldNames(entry)).containsExactlyInAnyOrder(
                "id", "bookId", "bookTitle", "bookAuthor", "bookCoverUrl", "title", "content", "updatedAt");
        assertThat(entry.get("bookAuthor").asString()).isEqualTo("Au");
        assertThat(bank).noneMatch(r -> r.get("title").asString().equals("Empty") && r.get("bookId").asLong() == book);

        mockMvc.perform(delete(url + "/" + id)).andExpect(status().isNoContent());
        mockMvc.perform(delete(url + "/" + id)).andExpect(status().isNotFound());
    }

    /** Regression (DB-06): edit dates had no time of day, so edits made the same day were listed by id. */
    @Test
    void reviewsEditedTheSameDayAreListedMostRecentlyEditedFirst() throws Exception {
        String url = "/api/books/" + book + "/reviews";
        long first = postForId(url, Map.of("title", "First", "content", "<p>1</p>"));
        long second = postForId(url, Map.of("title", "Second", "content", "<p>2</p>"));
        jdbc.update("UPDATE book_reviews SET updated_at = CURRENT_DATE WHERE book_id = ?", book);

        putJson(url + "/" + first, Map.of("content", "<p>1, edited</p>"));

        assertThat(getJson(url)).extracting(r -> r.get("id").asLong()).containsExactly(first, second);
        assertThat(getJson("/api/reviews")).extracting(r -> r.get("id").asLong())
                .filteredOn(r -> r == first || r == second).containsExactly(first, second);
    }

    @Test
    void bookmarksRecordHistory() throws Exception {
        mockMvc.perform(get("/api/books/" + book + "/bookmarks/latest")).andExpect(status().isNoContent());
        JsonNode first = postJson("/api/chapters/" + chapter + "/bookmarks", Map.of("scrollRatio", 0.25, "note", "  start  "));
        assertThat(fieldNames(first)).containsExactlyInAnyOrder("id", "chapterId", "chapterTitle", "bookId", "bookTitle",
                "bookAuthor", "bookCoverUrl", "scrollRatio", "note", "createdAt");
        assertThat(first.get("note").asString()).isEqualTo("start");
        assertThat(first.get("chapterTitle").asString()).isEqualTo("Ch");
        // No ratio (null) and a blank note; a non-numeric ratio is a 400 (InputValidationTest, BE-05).
        JsonNode second = postJson("/api/chapters/" + chapter + "/bookmarks", Map.of("note", "   "));
        assertThat(second.get("scrollRatio").isNull()).isTrue();
        assertThat(second.get("note").asString()).isEmpty();

        assertThat(getJson("/api/books/" + book + "/bookmarks/latest").get("id").asLong())
                .isEqualTo(second.get("id").asLong());
        JsonNode list = getJson("/api/bookmarks?bookId=" + book);
        assertThat(list).hasSize(2);
        assertThat(list.get(0).get("id").asLong()).isEqualTo(second.get("id").asLong());
        assertThat(find(getJson("/api/bookmarks"), first.get("id").asLong())).isNotNull();

        mockMvc.perform(post("/api/chapters/999999/bookmarks").contentType(APPLICATION_JSON).content("{}"))
                .andExpect(status().isNotFound());
        mockMvc.perform(delete("/api/bookmarks/" + first.get("id").asLong())).andExpect(status().isNoContent());
        mockMvc.perform(delete("/api/bookmarks/" + first.get("id").asLong())).andExpect(status().isNotFound());
    }

    @Test
    void savedPassages() throws Exception {
        long chapter2 = postForId("/api/books/" + book + "/chapters", Map.of("title", "Ch2", "orderIndex", 2));
        mockMvc.perform(post("/api/chapters/" + chapter + "/marks").contentType(APPLICATION_JSON).content("{\"quote\":\" \"}"))
                .andExpect(status().isBadRequest());

        postJson("/api/chapters/" + chapter2 + "/marks", Map.of("quote", "later chapter", "startOffset", 1));
        Map<String, Object> body = new HashMap<>();
        body.put("quote", "second");
        body.put("startOffset", 50);
        body.put("endOffset", 56);
        body.put("prefix", "p".repeat(250));
        body.put("note", "  " + "n".repeat(10200));
        JsonNode created = postJson("/api/chapters/" + chapter + "/marks", body);
        postJson("/api/chapters/" + chapter + "/marks", Map.of("quote", "first", "startOffset", 10));
        assertThat(fieldNames(created)).containsExactlyInAnyOrder("id", "bookId", "bookTitle", "bookAuthor", "chapterId",
                "chapterTitle", "chapterOrderIndex", "partOrderIndex", "quote", "prefix", "suffix", "startOffset",
                "endOffset", "note", "orphaned", "createdAt", "updatedAt");
        assertThat(created.get("prefix").asString()).hasSize(200);
        assertThat(created.get("note").asString()).hasSize(10000).startsWith("n");
        assertThat(created.get("suffix").asString()).isEmpty();

        JsonNode byBook = getJson("/api/books/" + book + "/marks");
        assertThat(byBook).extracting(m -> m.get("quote").asString()).containsExactly("first", "second", "later chapter");
        assertThat(getJson("/api/chapters/" + chapter + "/marks")).hasSize(2);

        long id = created.get("id").asLong();
        JsonNode edited = patchJson("/api/marks/" + id, "{\"note\":\"  short  \"}");
        assertThat(edited.get("note").asString()).isEqualTo("short");
        assertThat(patchJson("/api/marks/" + id, "{\"note\":\"   \"}").get("note").asString()).isEmpty();
        mockMvc.perform(patch("/api/marks/999999").contentType(APPLICATION_JSON).content("{}"))
                .andExpect(status().isNotFound());

        mockMvc.perform(delete("/api/marks/" + id)).andExpect(status().isNoContent());
        mockMvc.perform(delete("/api/marks/" + id)).andExpect(status().isNotFound());
    }

    @Test
    void passagesAreOrphanedAndRelinkedWhenTheExplanationChanges() throws Exception {
        long other = postForId("/api/books/" + book + "/chapters", Map.of("title", "Ch2", "orderIndex", 2));
        long kept = postForId("/api/chapters/" + chapter + "/marks",
                Map.of("quote", "kept", "prefix", "a ", "suffix", " b", "startOffset", 2, "endOffset", 6, "note", "n"));
        long lost = postForId("/api/chapters/" + chapter + "/marks", Map.of("quote", "lost", "startOffset", 20));
        long foreign = postForId("/api/chapters/" + other + "/marks", Map.of("quote", "foreign"));
        assertThat(getJson("/api/chapters/" + chapter + "/marks")).allMatch(m -> !m.get("orphaned").asBoolean());

        JsonNode updated = putJson("/api/chapters/" + chapter + "/marks/anchors", Map.of("marks", List.of(
                Map.of("id", kept, "prefix", "x ", "suffix", " y", "startOffset", 7, "endOffset", 11, "orphaned", false),
                Map.of("id", lost, "orphaned", true),
                Map.of("id", foreign, "orphaned", true))));
        assertThat(updated).hasSize(2);
        JsonNode keptMark = updated.get(0);
        assertThat(keptMark.get("id").asLong()).isEqualTo(kept);
        assertThat(keptMark.get("startOffset").asInt()).isEqualTo(7);
        assertThat(keptMark.get("prefix").asString()).isEqualTo("x ");
        assertThat(keptMark.get("quote").asString()).isEqualTo("kept");
        assertThat(keptMark.get("note").asString()).isEqualTo("n");
        assertThat(updated.get(1).get("orphaned").asBoolean()).isTrue();
        assertThat(updated.get(1).get("quote").asString()).isEqualTo("lost");
        assertThat(getJson("/api/chapters/" + other + "/marks").get(0).get("orphaned").asBoolean()).isFalse();

        JsonNode relinked = putJson("/api/chapters/" + chapter + "/marks/anchors", Map.of("marks", List.of(
                Map.of("id", lost, "quote", "new text", "prefix", "", "suffix", "!", "startOffset", 0, "endOffset", 8))));
        JsonNode lostMark = relinked.get(0);
        assertThat(lostMark.get("id").asLong()).isEqualTo(lost);
        assertThat(lostMark.get("orphaned").asBoolean()).isFalse();
        assertThat(lostMark.get("quote").asString()).isEqualTo("new text");
        assertThat(lostMark.get("suffix").asString()).isEqualTo("!");

        mockMvc.perform(put("/api/chapters/999999/marks/anchors").contentType(APPLICATION_JSON)
                        .content("{\"marks\":[]}"))
                .andExpect(status().isNotFound());
    }

    @Test
    void savedPassagesAcrossBooks() throws Exception {
        String tag = "x" + System.nanoTime();
        long otherBook = postForId("/api/books", Map.of("title", "Other " + tag, "author", "Zed" + tag));
        long otherChapter = postForId("/api/books/" + otherBook + "/chapters", Map.of("title", "Elsewhere"));
        long old = postForId("/api/chapters/" + chapter + "/marks",
                Map.of("quote", "OlderWords" + tag, "note", "Mine" + tag));
        long recent = postForId("/api/chapters/" + otherChapter + "/marks", Map.of("quote", "fresh"));
        jdbc.update("UPDATE explanation_marks SET created_at = TIMESTAMP '2020-01-01 00:00:00' WHERE id = ?", old);

        JsonNode all = getJson("/api/marks");
        assertThat(all).extracting(m -> m.get("id").asLong()).containsSubsequence(recent, old);
        JsonNode fresh = getJson("/api/marks?bookId=" + otherBook).get(0);
        assertThat(fresh.get("bookAuthor").asString()).isEqualTo("Zed" + tag);
        assertThat(fresh.get("partOrderIndex").isNull()).isTrue();

        assertThat(getJson("/api/marks?bookId=" + book)).extracting(m -> m.get("id").asLong()).containsExactly(old);
        assertThat(getJson("/api/marks?q=olderwords" + tag)).extracting(m -> m.get("id").asLong())
                .containsExactly(old);
        assertThat(getJson("/api/marks?q=MINE" + tag)).extracting(m -> m.get("id").asLong()).containsExactly(old);
        assertThat(getJson("/api/marks?q=zed" + tag)).extracting(m -> m.get("id").asLong()).containsExactly(recent);
        assertThat(getJson("/api/marks?q=" + tag + "&bookId=" + otherBook)).hasSize(1);
        assertThat(getJson("/api/marks?q=elsewhere&bookId=" + book)).isEmpty();
    }

    @Test
    void favoriteChapters() throws Exception {
        String url = "/api/chapters/" + chapter + "/favorite";
        putJson("/api/chapters/" + chapter + "/explanation", Map.of("content", "<p>worth re-reading</p>"));
        long plain = postForId("/api/books/" + book + "/chapters", Map.of("title", "Plain", "orderIndex", 2));
        long otherBook = postForId("/api/books", Map.of("title", "Other " + System.nanoTime(), "author", "Zed"));
        long otherChapter = postForId("/api/books/" + otherBook + "/chapters", Map.of("title", "Elsewhere"));

        JsonNode created = putJson(url, Map.of("note", "  the key chapter  "));
        assertThat(fieldNames(created)).containsExactlyInAnyOrder("id", "chapterId", "chapterTitle", "chapterOrderIndex",
                "chapterSummary", "hasExplanation", "bookId", "bookTitle", "bookAuthor", "bookCoverUrl", "note",
                "createdAt");
        assertThat(created.get("note").asString()).isEqualTo("the key chapter");
        assertThat(created.get("hasExplanation").asBoolean()).isTrue();
        assertThat(created.get("bookAuthor").asString()).isEqualTo("Au");

        // Upsert: starring again (no body) keeps the favorite and its note; a note replaces it, blank clears it.
        String again = mockMvc.perform(put(url)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertThat(objectMapper.readTree(again).get("id").asLong()).isEqualTo(created.get("id").asLong());
        assertThat(objectMapper.readTree(again).get("note").asString()).isEqualTo("the key chapter");
        assertThat(putJson(url, Map.of("note", "   ")).get("note").asString()).isEmpty();
        mockMvc.perform(put(url).contentType(APPLICATION_JSON).content("{\"note\":\"" + "n".repeat(501) + "\"}"))
                .andExpect(status().isBadRequest());

        putJson("/api/chapters/" + plain + "/favorite", Map.of());
        putJson("/api/chapters/" + otherChapter + "/favorite", Map.of("note", "different book"));
        jdbc.update("UPDATE chapter_favorites SET created_at = TIMESTAMP '2020-01-01 00:00:00' WHERE chapter_id = ?", chapter);

        JsonNode mine = getJson("/api/favorites?bookId=" + book);
        assertThat(mine).extracting(f -> f.get("chapterTitle").asString()).containsExactly("Plain", "Ch");
        assertThat(mine.get(0).get("hasExplanation").asBoolean()).isFalse();
        assertThat(getJson("/api/favorites")).extracting(f -> f.get("chapterId").asLong())
                .contains(chapter, plain, otherChapter);
        assertThat(getJson("/api/favorites?q=DIFFERENT")).extracting(f -> f.get("chapterId").asLong())
                .containsExactly(otherChapter);
        assertThat(getJson("/api/favorites?bookId=" + book + "&q=zed")).isEmpty();
        assertThat(getJson("/api/favorites?bookId=" + otherBook + "&q=zed")).hasSize(1);

        mockMvc.perform(delete(url)).andExpect(status().isNoContent());
        // Idempotent: unstarring twice is fine; only a missing chapter is a 404.
        mockMvc.perform(delete(url)).andExpect(status().isNoContent());
        assertThat(getJson("/api/favorites?bookId=" + book)).extracting(f -> f.get("chapterId").asLong())
                .containsExactly(plain);
        mockMvc.perform(put("/api/chapters/999999/favorite")).andExpect(status().isNotFound());
        mockMvc.perform(delete("/api/chapters/999999/favorite")).andExpect(status().isNotFound());
    }

    /** Regression: listing bookmarks / saved passages loaded the chapter (and its explanation) and book per row. */
    @Test
    void historyListsDoNotQueryPerRow() throws Exception {
        long fewBook = postForId("/api/books", Map.of("title", "Few"));
        long fewChapter = postForId("/api/books/" + fewBook + "/chapters", Map.of("title", "F"));
        postForId("/api/chapters/" + fewChapter + "/bookmarks", Map.of());
        postForId("/api/chapters/" + fewChapter + "/marks", Map.of("quote", "q"));
        putJson("/api/chapters/" + fewChapter + "/favorite", Map.of());
        for (int i = 0; i < 4; i++) {
            long c = postForId("/api/books/" + book + "/chapters", Map.of("title", "M" + i, "orderIndex", i + 10));
            postForId("/api/chapters/" + c + "/bookmarks", Map.of());
            postForId("/api/chapters/" + c + "/marks", Map.of("quote", "q" + i));
            putJson("/api/chapters/" + c + "/favorite", Map.of());
        }

        assertThat(statementsFor("/api/bookmarks?bookId=" + book)).isEqualTo(statementsFor("/api/bookmarks?bookId=" + fewBook));
        assertThat(statementsFor("/api/books/" + book + "/marks")).isEqualTo(statementsFor("/api/books/" + fewBook + "/marks"));
        assertThat(statementsFor("/api/marks?bookId=" + book)).isEqualTo(statementsFor("/api/marks?bookId=" + fewBook));
        assertThat(statementsFor("/api/favorites?bookId=" + book)).isEqualTo(statementsFor("/api/favorites?bookId=" + fewBook));
    }

    private long statementsFor(String url) throws Exception {
        Statistics stats = entityManagerFactory.unwrap(SessionFactory.class).getStatistics();
        stats.clear();
        getJson(url);
        return stats.getPrepareStatementCount();
    }

    private void putMissing(String url, String body) throws Exception {
        mockMvc.perform(put(url).contentType(APPLICATION_JSON).content(body)).andExpect(status().isNotFound());
    }

    private JsonNode patchJson(String url, String body) throws Exception {
        return objectMapper.readTree(mockMvc.perform(patch(url).contentType(APPLICATION_JSON).content(body))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    }

    private static JsonNode find(JsonNode list, long id) {
        for (JsonNode n : list) if (n.get("id").asLong() == id) return n;
        return null;
    }

    private static List<String> fieldNames(JsonNode node) {
        List<String> names = new ArrayList<>();
        node.propertyNames().forEach(names::add);
        return names;
    }

    private JsonNode getJson(String url) throws Exception {
        return objectMapper.readTree(mockMvc.perform(get(url))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
    }
}
