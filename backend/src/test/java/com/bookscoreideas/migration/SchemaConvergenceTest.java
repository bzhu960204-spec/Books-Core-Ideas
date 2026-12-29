package com.bookscoreideas.migration;

import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.FlywayException;
import org.junit.jupiter.api.Test;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * DB-01: Flyway is the only source of the schema. A database built from scratch by
 * the migrations and the real (legacy) database, whose tables were originally made
 * by Hibernate, must end up with exactly the same schema, so that Hibernate's
 * ddl-auto=validate (checked against fresh databases by every Spring test) holds
 * for both. Migrations that could fail half-way (H2 commits each DDL statement)
 * must stop in their guards, before changing anything.
 */
class SchemaConvergenceTest {

    @Test
    void legacyDatabaseEndsUpWithTheSameSchemaAsAFreshOne() throws Exception {
        String fresh = newDatabase();
        flyway(fresh, "0").migrate();

        String legacy = newLegacyDatabaseAtV7();
        flyway(legacy, "7").migrate();

        assertThat(snapshot(legacy)).containsExactlyElementsOf(snapshot(fresh));
    }

    @Test
    void legacyDataSurvivesAndNullFlagsBecomeFalse() throws Exception {
        String legacy = newLegacyDatabaseAtV7();
        try (Connection c = connect(legacy); Statement s = c.createStatement()) {
            s.execute("INSERT INTO BOOKS (ID, TITLE, STRUCTURE_TYPE, CHAPTER_IMAGES_ENABLED) VALUES (1, 'Legacy', NULL, NULL)");
            s.execute("INSERT INTO PARTS (ID, TITLE, BOOK_ID) VALUES (1, 'Part', 1)");
            s.execute("INSERT INTO CHAPTERS (ID, TITLE, SUMMARY, BOOK_ID, PART_ID) VALUES (1, 'Ch', 'long summary', 1, 1)");
            s.execute("INSERT INTO KEY_IDEAS (ID, CONTENT, CHAPTER_ID, HIGHLIGHTED) VALUES (1, 'idea', 1, NULL)");
            s.execute("INSERT INTO EXCERPTS (ID, CONTENT, CHAPTER_ID, HIGHLIGHTED) VALUES (1, 'quote', 1, TRUE)");
            s.execute("INSERT INTO CHAPTER_EXPLANATIONS (ID, CHAPTER_ID, CONTENT) VALUES (1, 1, '<p>expl</p>')");
            s.execute("INSERT INTO BOOK_REVIEWS (ID, BOOK_ID, CONTENT) VALUES (1, 1, 'review')");
            s.execute("INSERT INTO CHAPTER_IMAGES (ID, CHAPTER_ID, FILENAME) VALUES (1, 1, 'a.png')");
            s.execute("INSERT INTO READING_BOOKMARKS (ID, BOOK_ID, CHAPTER_ID, NOTE) VALUES (1, 1, 1, 'here')");
            s.execute("INSERT INTO EXPLANATION_MARKS (ID, BOOK_ID, CHAPTER_ID, QUOTE) VALUES (1, 1, 1, 'q')");
            s.execute("INSERT INTO BOOK_COLLECTIONS (ID, NAME) VALUES (1, 'Folder')");
            s.execute("INSERT INTO BOOK_COLLECTION_ITEMS (ID, COLLECTION_ID, BOOK_ID) VALUES (1, 1, 1)");
        }

        flyway(legacy, "7").migrate();

        try (Connection c = connect(legacy); Statement s = c.createStatement()) {
            assertThat(row(s, "SELECT TITLE, STRUCTURE_TYPE, CHAPTER_IMAGES_ENABLED FROM BOOKS"))
                    .containsExactly("Legacy", "CHAPTERS", "FALSE");
            // V13 drops the removed key ideas and excerpts, rows and all.
            assertThat(row(s, "SELECT COUNT(*) FROM INFORMATION_SCHEMA.TABLES "
                    + "WHERE TABLE_NAME IN ('KEY_IDEAS', 'EXCERPTS')")).containsExactly("0");
            assertThat(row(s, "SELECT SUMMARY, PART_ID FROM CHAPTERS")).containsExactly("long summary", "1");
            assertThat(row(s, "SELECT CONTENT FROM CHAPTER_EXPLANATIONS")).containsExactly("<p>expl</p>");
            for (String table : List.of("PARTS", "BOOK_REVIEWS", "CHAPTER_IMAGES", "READING_BOOKMARKS",
                    "EXPLANATION_MARKS", "BOOK_COLLECTIONS", "BOOK_COLLECTION_ITEMS")) {
                assertThat(row(s, "SELECT COUNT(*) FROM " + table)).as(table).containsExactly("1");
            }
            // V15: existing passages get a uid and the defaults of the sync columns.
            assertThat(row(s, "SELECT LENGTH(UID), DELETED_AT, ANCHOR_STALE, SOURCE FROM EXPLANATION_MARKS"))
                    .containsExactly("36", null, "FALSE", "desktop");
        }
    }

    @Test
    void unknownConstraintAbortsV8BeforeChangingAnything() throws Exception {
        String legacy = newLegacyDatabaseAtV7();
        try (Connection c = connect(legacy); Statement s = c.createStatement()) {
            s.execute("ALTER TABLE BOOKS ADD CONSTRAINT UK_SURPRISE UNIQUE (ISBN)");
        }

        assertThatThrownBy(() -> flyway(legacy, "7").migrate())
                .isInstanceOf(FlywayException.class)
                .hasMessageContaining("V8 aborted: unexpected constraint BOOKS.UK_SURPRISE");

        try (Connection c = connect(legacy); Statement s = c.createStatement()) {
            assertThat(row(s, "SELECT COUNT(*) FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS "
                    + "WHERE CONSTRAINT_NAME = 'FKED84IWJ3KFAGV35ULS80TXKJ4'")).containsExactly("1");
        }
    }

    @Test
    void violatingDataAbortsV9BeforeChangingAnything() throws Exception {
        String legacy = newLegacyDatabaseAtV7();
        try (Connection c = connect(legacy); Statement s = c.createStatement()) {
            s.execute("INSERT INTO BOOK_COLLECTIONS (ID, NAME) VALUES (1, 'Folder')");
            s.execute("INSERT INTO BOOK_COLLECTION_ITEMS (COLLECTION_ID, BOOK_ID) VALUES (1, 42)");
        }

        assertThatThrownBy(() -> flyway(legacy, "7").migrate())
                .isInstanceOf(FlywayException.class)
                .hasMessageContaining("V9 aborted: BOOK_COLLECTION_ITEMS with missing book (1 rows)");

        try (Connection c = connect(legacy); Statement s = c.createStatement()) {
            assertThat(row(s, "SELECT MAX(\"version\") FROM \"flyway_schema_history\" WHERE \"success\""))
                    .containsExactly("8");
            // Still V8's default rule, not V9's CASCADE. H2 up to 2.3 calls the default
            // RESTRICT, 2.4 NO ACTION (SQL standard); both reject the delete (BE-10).
            assertThat(row(s, "SELECT DELETE_RULE FROM INFORMATION_SCHEMA.REFERENTIAL_CONSTRAINTS "
                    + "WHERE CONSTRAINT_NAME = 'FK_PARTS_BOOK'")).singleElement().isIn("RESTRICT", "NO ACTION");
        }
    }

    /** DB-06: "not set" is stored one way (NULL), and day-only edit dates become midnight timestamps. */
    @Test
    void v10StoresUnsetReadingStatusAsNullAndKeepsEditDates() throws Exception {
        String legacy = newLegacyDatabaseAtV7();
        try (Connection c = connect(legacy); Statement s = c.createStatement()) {
            s.execute("INSERT INTO BOOKS (ID, TITLE, READING_STATUS, STRUCTURE_TYPE) VALUES (1, 'Empty', '', 'CHAPTERS')");
            s.execute("INSERT INTO BOOKS (ID, TITLE, READING_STATUS, STRUCTURE_TYPE) VALUES (2, 'Null', NULL, 'PARTS')");
            s.execute("INSERT INTO BOOKS (ID, TITLE, READING_STATUS, STRUCTURE_TYPE) VALUES (3, 'Set', 'READING', 'CHAPTERS')");
            s.execute("INSERT INTO CHAPTERS (ID, TITLE, BOOK_ID) VALUES (1, 'Ch', 1)");
            s.execute("INSERT INTO BOOK_REVIEWS (ID, BOOK_ID, CONTENT, UPDATED_AT) VALUES (1, 1, 'r', DATE '2026-06-09')");
            s.execute("INSERT INTO CHAPTER_EXPLANATIONS (ID, CHAPTER_ID, CONTENT, UPDATED_AT) VALUES (1, 1, 'e', DATE '2026-09-26')");
        }

        flyway(legacy, "7").migrate();

        try (Connection c = connect(legacy); Statement s = c.createStatement()) {
            assertThat(row(s, "SELECT LISTAGG(COALESCE(READING_STATUS, '<null>') || '/' || STRUCTURE_TYPE, ',') "
                    + "WITHIN GROUP (ORDER BY ID) FROM BOOKS"))
                    .containsExactly("<null>/CHAPTERS,<null>/PARTS,READING/CHAPTERS");
            assertThat(row(s, "SELECT UPDATED_AT FROM BOOK_REVIEWS")).containsExactly("2026-06-09 00:00:00");
            assertThat(row(s, "SELECT UPDATED_AT FROM CHAPTER_EXPLANATIONS")).containsExactly("2026-09-26 00:00:00");
        }
    }

    @Test
    void unknownBookValuesAbortV10BeforeChangingAnything() throws Exception {
        String legacy = newLegacyDatabaseAtV7();
        try (Connection c = connect(legacy); Statement s = c.createStatement()) {
            s.execute("INSERT INTO BOOKS (ID, TITLE, READING_STATUS, STRUCTURE_TYPE) VALUES (1, 'Empty', '', 'CHAPTERS')");
            s.execute("INSERT INTO BOOKS (ID, TITLE, READING_STATUS, STRUCTURE_TYPE) VALUES (2, 'Odd', 'DONE', 'CHAPTERS')");
            s.execute("INSERT INTO BOOK_REVIEWS (ID, BOOK_ID, CONTENT, UPDATED_AT) VALUES (1, 1, 'r', DATE '2026-06-09')");
        }

        assertThatThrownBy(() -> flyway(legacy, "7").migrate())
                .isInstanceOf(FlywayException.class)
                .hasMessageContaining("V10 aborted: BOOKS.READING_STATUS has an unknown value 'DONE' (1 rows)");

        try (Connection c = connect(legacy); Statement s = c.createStatement()) {
            assertThat(row(s, "SELECT MAX(\"version\") FROM \"flyway_schema_history\" WHERE \"success\""))
                    .containsExactly("9");
            assertThat(row(s, "SELECT READING_STATUS FROM BOOKS WHERE ID = 1")).containsExactly("");
            assertThat(row(s, "SELECT DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS "
                    + "WHERE TABLE_NAME = 'BOOK_REVIEWS' AND COLUMN_NAME = 'UPDATED_AT'")).containsExactly("DATE");
        }
    }

    /** V16: each chapter's latest bookmark becomes its reading progress; bookmarks stay as they are. */
    @Test
    void v16SeedsReadingProgressFromTheLatestBookmarkPerChapter() throws Exception {
        String url = newLegacyDatabaseAtV7();
        try (Connection c = connect(url); Statement s = c.createStatement()) {
            s.execute("INSERT INTO BOOKS (ID, TITLE, STRUCTURE_TYPE) VALUES (1, 'B', 'CHAPTERS')");
            s.execute("INSERT INTO CHAPTERS (ID, TITLE, BOOK_ID) VALUES (1, 'C1', 1), (2, 'C2', 1), (3, 'C3', 1)");
            s.execute("INSERT INTO READING_BOOKMARKS (ID, BOOK_ID, CHAPTER_ID, SCROLL_RATIO, CREATED_AT) VALUES "
                    + "(1, 1, 1, 0.2, TIMESTAMP '2020-01-01 00:00:00'), "
                    + "(2, 1, 1, 1.7, TIMESTAMP '2020-02-01 00:00:00'), "
                    + "(3, 1, 1, 0.9, TIMESTAMP '2019-01-01 00:00:00'), "
                    + "(4, 1, 2, NULL, NULL)");
        }

        flyway(url, "7").migrate();

        try (Connection c = connect(url); Statement s = c.createStatement()) {
            // Ratios are clamped into 0..1; a bookmark without one counts as the top.
            assertThat(row(s, "SELECT BOOK_ID, SCROLL_RATIO, UPDATED_AT FROM READING_PROGRESS WHERE CHAPTER_ID = 1"))
                    .containsExactly("1", "1.0", "2020-02-01 00:00:00");
            assertThat(row(s, "SELECT SCROLL_RATIO, UPDATED_AT IS NOT NULL FROM READING_PROGRESS WHERE CHAPTER_ID = 2"))
                    .containsExactly("0.0", "TRUE");
            assertThat(row(s, "SELECT COUNT(*) FROM READING_PROGRESS WHERE CHAPTER_ID = 3")).containsExactly("0");
            assertThat(row(s, "SELECT COUNT(*), COUNT(EXCERPT) FROM READING_BOOKMARKS")).containsExactly("4", "0");
        }
    }

    @Test
    void unknownStructureTypeAbortsV10() throws Exception {
        String legacy = newLegacyDatabaseAtV7();
        try (Connection c = connect(legacy); Statement s = c.createStatement()) {
            s.execute("INSERT INTO BOOKS (ID, TITLE, STRUCTURE_TYPE) VALUES (1, 'Odd', 'parts')");
        }

        assertThatThrownBy(() -> flyway(legacy, "7").migrate())
                .isInstanceOf(FlywayException.class)
                .hasMessageContaining("V10 aborted: BOOKS.STRUCTURE_TYPE has an unknown value 'parts' (1 rows)");
    }

    private static String newDatabase() {
        return "jdbc:h2:mem:schema-" + UUID.randomUUID() + ";DB_CLOSE_DELAY=-1";
    }

    /** The real database's schema just before V8; Flyway history baselined at 7. */
    private static String newLegacyDatabaseAtV7() throws SQLException {
        String url = newDatabase();
        try (Connection c = connect(url); Statement s = c.createStatement()) {
            s.execute("RUNSCRIPT FROM 'classpath:db/legacy-schema-v7.sql'");
        }
        return url;
    }

    private static Flyway flyway(String url, String baselineVersion) {
        return Flyway.configure()
                .dataSource(url, "sa", "")
                .locations("classpath:db/migration")
                .baselineOnMigrate(true)
                .baselineVersion(baselineVersion)
                .load();
    }

    private static List<String> snapshot(String url) throws SQLException {
        try (Connection c = connect(url)) {
            return SchemaSnapshot.of(c);
        }
    }

    private static Connection connect(String url) throws SQLException {
        return DriverManager.getConnection(url, "sa", "");
    }

    private static List<String> row(Statement s, String sql) throws SQLException {
        try (ResultSet rs = s.executeQuery(sql)) {
            assertThat(rs.next()).as(sql).isTrue();
            List<String> values = new ArrayList<>();
            for (int i = 1; i <= rs.getMetaData().getColumnCount(); i++) {
                values.add(rs.getString(i));
            }
            assertThat(rs.next()).as(sql + " returns one row").isFalse();
            return values;
        }
    }
}
