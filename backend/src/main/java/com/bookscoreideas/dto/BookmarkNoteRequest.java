package com.bookscoreideas.dto;

import jakarta.validation.constraints.Size;

/** Body of PATCH /api/bookmarks/{id}; null or blank clears the note. */
public record BookmarkNoteRequest(
        @Size(max = 500) String note) {
}
