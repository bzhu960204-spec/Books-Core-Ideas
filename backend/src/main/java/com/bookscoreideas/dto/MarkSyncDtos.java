package com.bookscoreideas.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.util.List;

/**
 * Edits to saved passages made on the phone, sent back over the mobile sync port
 * (doc/mobile-app/two-way-marks-sync.md §5.1), and what became of each.
 */
public final class MarkSyncDtos {

    private MarkSyncDtos() {
    }

    public record Request(List<Edit> edits) {
    }

    /**
     * One passage's pending change. {@code anchor} is the new anchor for {@code create}, and the
     * phone's copy for {@code update} / {@code delete} (used only to rebuild a passage this
     * computer no longer has). {@code baseNote}: the note as the phone last received it.
     */
    public record Edit(String uid, String op, BookRef book, ChapterRef chapter, Anchor anchor,
                       String explanationHash, String note, String baseNote, String editedAt) {
    }

    public record BookRef(String title, String author) {
    }

    /** {@code key}: "part/chapter" (or "chapter") positions as the phone's chaptersOf numbers them. */
    public record ChapterRef(String key, String title, String partTitle) {
    }

    public record Anchor(String quote, String prefix, String suffix, Integer startOffset, Integer endOffset) {
    }

    public record Response(List<Result> results) {
    }

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Result(String uid, String status, String message) {
    }
}
