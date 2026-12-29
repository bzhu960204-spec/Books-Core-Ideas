package com.bookscoreideas.service;

import com.bookscoreideas.dto.ProgressDto;
import com.bookscoreideas.dto.RecentReadDto;
import com.bookscoreideas.entity.ReadingProgress;
import com.bookscoreideas.repository.ChapterRepository;
import com.bookscoreideas.repository.ReadingProgressRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;

/**
 * Automatic reading progress (doc/reading-progress-and-bookmarks/design.md): where the
 * reader is in each chapter's explanation. The client saves only real reading, not a
 * quick look at another chapter, so a book's most recently saved chapter is where to
 * continue and the next ones are its recent reads.
 */
@Service
public class ReadingProgressService {

    private final ReadingProgressRepository progressRepository;
    private final ChapterRepository chapterRepository;

    public ReadingProgressService(ReadingProgressRepository progressRepository, ChapterRepository chapterRepository) {
        this.progressRepository = progressRepository;
        this.chapterRepository = chapterRepository;
    }

    /** Creates or overwrites the chapter's progress, as of now. @return empty if the chapter does not exist */
    @Transactional
    public Optional<ProgressDto> save(Long chapterId, double scrollRatio) {
        return chapterRepository.findById(chapterId).map(chapter -> {
            ReadingProgress progress = progressRepository.findByChapterId(chapterId).orElseGet(() -> {
                ReadingProgress created = new ReadingProgress();
                created.setChapter(chapter);
                created.setBook(chapter.getBook());
                return created;
            });
            progress.setScrollRatio(scrollRatio);
            progress.setUpdatedAt(LocalDateTime.now().truncatedTo(ChronoUnit.MICROS));
            ReadingProgress saved = progressRepository.save(progress);
            return ProgressDto.of(chapterId, chapter.getBook().getId(), saved.getScrollRatio(), saved.getUpdatedAt());
        });
    }

    /** The book's progress per chapter, most recently read first. */
    @Transactional(readOnly = true)
    public List<ProgressDto> list(Long bookId) {
        return progressRepository.findRowsByBookId(bookId).stream()
                .map(r -> ProgressDto.of(r.getChapterId(), r.getBookId(), r.getScrollRatio(), r.getUpdatedAt()))
                .toList();
    }

    /** Up to {@code limit} books, each with its most recently read chapter, most recent first. */
    @Transactional(readOnly = true)
    public List<RecentReadDto> recent(int limit) {
        List<RecentReadDto> result = new ArrayList<>();
        Set<Long> seen = new HashSet<>();
        for (ReadingProgressRepository.RecentRow r : progressRepository.findLatestPerBook()) {
            if (result.size() >= limit) break;
            if (!seen.add(r.getBookId())) continue;
            result.add(RecentReadDto.of(r.getBookId(), r.getBookTitle(), r.getBookAuthor(), r.getBookCoverUrl(),
                    r.getChapterId(), r.getChapterTitle(), r.getScrollRatio(), r.getUpdatedAt()));
        }
        return result;
    }
}
