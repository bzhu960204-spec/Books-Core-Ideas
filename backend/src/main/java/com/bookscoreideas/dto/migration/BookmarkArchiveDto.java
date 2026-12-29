package com.bookscoreideas.dto.migration;

// A reading bookmark on the chapter's explanation (format v2). createdAt: ISO date-time;
// it orders the bookmarks list, so it is kept as is. excerpt was added later (null in
// older archives).
public record BookmarkArchiveDto(
        Double scrollRatio,
        String note,
        String createdAt,
        String excerpt
) {}