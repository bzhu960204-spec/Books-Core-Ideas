package com.bookscoreideas.service;

import com.bookscoreideas.dto.MarkSyncDtos.Anchor;
import com.bookscoreideas.dto.MarkSyncDtos.ChapterRef;
import com.bookscoreideas.dto.MarkSyncDtos.Edit;
import com.bookscoreideas.dto.MarkSyncDtos.Result;
import com.bookscoreideas.entity.Book;
import com.bookscoreideas.entity.Chapter;
import com.bookscoreideas.entity.ExplanationMark;
import com.bookscoreideas.entity.Part;
import com.bookscoreideas.repository.BookRepository;
import com.bookscoreideas.repository.ChapterExplanationRepository;
import com.bookscoreideas.repository.ChapterRepository;
import com.bookscoreideas.repository.ExplanationMarkRepository;
import com.bookscoreideas.repository.PartRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;

/**
 * Applies the phone's edits to saved passages (doc/mobile-app/two-way-marks-sync.md §6, §7).
 * Each edit runs in its own transaction and gets its own result; a failing edit does not
 * affect the others. Every rule is idempotent, so the phone can resend a batch safely.
 * Whether this computer changed a note is decided by comparing contents, never times.
 */
@Service
public class MarkSyncService {

    public static final int MAX_EDITS = 500;
    public static final int MAX_QUOTE = 10000;

    public static final String APPLIED = "applied";
    public static final String MERGED = "merged";
    public static final String KEPT = "kept";
    public static final String RESTORED = "restored";
    public static final String FAILED = "failed";

    static final String MERGE_SEPARATOR = "---";
    static final String TRUNCATED = "…（手机内容过长，已截断）";
    private static final DateTimeFormatter MERGE_TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");
    private static final Logger log = LoggerFactory.getLogger(MarkSyncService.class);

    private final ExplanationMarkRepository markRepository;
    private final BookRepository bookRepository;
    private final PartRepository partRepository;
    private final ChapterRepository chapterRepository;
    private final ChapterExplanationRepository explanationRepository;
    private final TransactionTemplate transaction;
    private final Clock clock;

    public MarkSyncService(ExplanationMarkRepository markRepository, BookRepository bookRepository,
                           PartRepository partRepository, ChapterRepository chapterRepository,
                           ChapterExplanationRepository explanationRepository,
                           PlatformTransactionManager transactionManager) {
        this.markRepository = markRepository;
        this.bookRepository = bookRepository;
        this.partRepository = partRepository;
        this.chapterRepository = chapterRepository;
        this.explanationRepository = explanationRepository;
        this.transaction = new TransactionTemplate(transactionManager);
        this.clock = Clock.systemDefaultZone();
    }

    /** One result per edit, in the same order. */
    public List<Result> sync(List<Edit> edits) {
        Map<String, Long> books = new HashMap<>();
        List<Result> results = new ArrayList<>(edits.size());
        for (Edit edit : edits) {
            String uid = edit != null ? BookTreeWriter.normalizeUid(edit.uid()) : null;
            String rawUid = edit != null ? edit.uid() : null;
            if (uid == null) {
                results.add(new Result(rawUid, FAILED, "标记编号无效"));
                continue;
            }
            try {
                results.add(transaction.execute(status -> apply(uid, edit, books)));
            } catch (RuntimeException e) {
                log.warn("Could not apply the phone's {} of mark {}", edit.op(), uid, e);
                results.add(new Result(uid, FAILED, "电脑端处理出错：" + e.getMessage()));
            }
        }
        return results;
    }

    private Result apply(String uid, Edit edit, Map<String, Long> books) {
        Optional<ExplanationMark> existing = markRepository.findByUid(uid);
        String op = edit.op() == null ? "" : edit.op();
        return switch (op) {
            case "create" -> existing.isPresent() ? new Result(uid, APPLIED, null) : insert(uid, edit, books, APPLIED);
            case "update" -> update(uid, edit, existing, books);
            case "delete" -> delete(uid, edit, existing);
            default -> new Result(uid, FAILED, "未知的操作：" + op);
        };
    }

    private Result update(String uid, Edit edit, Optional<ExplanationMark> existing, Map<String, Long> books) {
        if (existing.isEmpty()) return insert(uid, edit, books, RESTORED);
        ExplanationMark mark = existing.get();
        String mine = MarkService.normalizeNote(edit.note());
        if (mark.getDeletedAt() != null) {
            mark.setDeletedAt(null);
            mark.setDeletedBy(null);
            mark.setNote(mine);
            return new Result(uid, RESTORED, "这条标记在电脑上已删除，已恢复并采用手机上的内容");
        }
        String current = text(mark.getNote());
        if (current.equals(text(mine))) return new Result(uid, APPLIED, null);
        if (current.equals(text(edit.baseNote()))) {
            mark.setNote(mine);
            return new Result(uid, APPLIED, null);
        }
        String header = mergeHeader(edit.editedAt());
        int at = current.lastIndexOf(header);
        // Resent after an earlier merge: the note already is "its desktop part + this edit".
        if (at < 0 || !current.equals(text(merge(current.substring(0, at).stripTrailing(), header, text(mine))))) {
            mark.setNote(merge(current, header, text(mine)));
        }
        return new Result(uid, MERGED, "电脑上也改过这条笔记，两份内容已合并");
    }

    private Result delete(String uid, Edit edit, Optional<ExplanationMark> existing) {
        if (existing.isEmpty() || existing.get().getDeletedAt() != null) return new Result(uid, APPLIED, null);
        ExplanationMark mark = existing.get();
        if (!text(mark.getNote()).equals(text(edit.baseNote()))) {
            return new Result(uid, KEPT, "电脑上改过这条标记，没有删除");
        }
        mark.setDeletedAt(LocalDateTime.now(clock));
        mark.setDeletedBy(ExplanationMark.SOURCE_PHONE);
        return new Result(uid, APPLIED, null);
    }

    /** A passage this computer does not have yet: created on the phone, or rebuilt from the phone's copy. */
    private Result insert(String uid, Edit edit, Map<String, Long> books, String status) {
        Anchor anchor = edit.anchor();
        if (anchor == null || anchor.quote() == null || anchor.quote().isBlank()) {
            return new Result(uid, FAILED, "缺少标记的原文");
        }
        if (anchor.quote().length() > MAX_QUOTE) return new Result(uid, FAILED, "标记的原文过长");
        if (edit.book() == null || edit.book().title() == null || edit.book().title().isBlank()) {
            return new Result(uid, FAILED, "缺少书名");
        }
        Long bookId = books.computeIfAbsent(MigrationService.bookKey(edit.book().title(), edit.book().author()),
                this::findBook);
        if (bookId == null) return new Result(uid, FAILED, "电脑上没有这本书");
        Optional<Chapter> chapter = findChapter(bookRepository.getReferenceById(bookId), edit.chapter());
        if (chapter.isEmpty()) return new Result(uid, FAILED, "这一章在电脑上已调整，请先同步这本书");

        ExplanationMark mark = new ExplanationMark();
        mark.setUid(uid);
        mark.setChapter(chapter.get());
        mark.setBook(chapter.get().getBook());
        mark.setQuote(anchor.quote());
        mark.setPrefix(MarkService.truncate(anchor.prefix(), MarkService.MAX_CONTEXT));
        mark.setSuffix(MarkService.truncate(anchor.suffix(), MarkService.MAX_CONTEXT));
        mark.setStartOffset(anchor.startOffset());
        mark.setEndOffset(anchor.endOffset());
        mark.setNote(MarkService.normalizeNote(edit.note()));
        mark.setSource(ExplanationMark.SOURCE_PHONE);
        mark.setAnchorStale(!explanationHashMatches(chapter.get().getId(), edit.explanationHash()));
        mark.setCreatedAt(parseInstant(edit.editedAt()).orElse(null));
        markRepository.save(mark);
        return new Result(uid, status, RESTORED.equals(status)
                ? "这条标记在电脑上已删除，已按手机上的内容恢复" : null);
    }

    /** The oldest book with the phone's (title, author) key, as the migration import matches books. */
    private Long findBook(String key) {
        return bookRepository.findAll().stream()
                .filter(b -> MigrationService.bookKey(b.getTitle(), b.getAuthor()).equals(key))
                .map(Book::getId)
                .min(Comparator.naturalOrder())
                .orElse(null);
    }

    /**
     * The chapter at the phone's position if its title still matches; otherwise the only chapter
     * of the book with the same part and chapter titles (the desktop's table of contents changed).
     */
    Optional<Chapter> findChapter(Book book, ChapterRef ref) {
        if (ref == null || ref.title() == null) return Optional.empty();
        List<PhoneChapter> chapters = phoneChapters(book);
        String title = ref.title().trim();
        for (PhoneChapter c : chapters) {
            if (c.key().equals(ref.key()) && Objects.equals(c.chapter().getTitle().trim(), title)) {
                return Optional.of(c.chapter());
            }
        }
        String partTitle = text(ref.partTitle());
        List<Chapter> byTitle = chapters.stream()
                .filter(c -> c.chapter().getTitle().trim().equals(title) && text(c.partTitle()).equals(partTitle))
                .map(PhoneChapter::chapter)
                .toList();
        return byTitle.size() == 1 ? Optional.of(byTitle.get(0)) : Optional.empty();
    }

    private record PhoneChapter(String key, Chapter chapter, String partTitle) {
    }

    /**
     * The book's chapters keyed as the phone's chaptersOf (mobile/src/data/archive.js) keys the
     * exported book.json: the archive's order, stably sorted by orderIndex (missing = 0). Like
     * the phone, chapters outside any part of a PARTS book are left out.
     */
    private List<PhoneChapter> phoneChapters(Book book) {
        Comparator<Integer> byOrder = Comparator.comparingInt(i -> i == null ? 0 : i);
        List<PhoneChapter> result = new ArrayList<>();
        if (book.isPartsBook()) {
            List<Part> parts = new ArrayList<>(partRepository.findByBookIdOrderByOrderIndexAsc(book.getId()));
            parts.sort(Comparator.comparing(Part::getOrderIndex, byOrder));
            for (int pi = 0; pi < parts.size(); pi++) {
                Part part = parts.get(pi);
                List<Chapter> chapters = new ArrayList<>(chapterRepository.findByPart_IdOrderByOrderIndexAsc(part.getId()));
                chapters.sort(Comparator.comparing(Chapter::getOrderIndex, byOrder));
                for (int ci = 0; ci < chapters.size(); ci++) {
                    result.add(new PhoneChapter(pi + "/" + ci, chapters.get(ci), part.getTitle()));
                }
            }
        } else {
            List<Chapter> chapters = new ArrayList<>(chapterRepository.findByBookIdOrderByOrderIndexAsc(book.getId()));
            chapters.sort(Comparator.comparing(Chapter::getOrderIndex, byOrder));
            for (int ci = 0; ci < chapters.size(); ci++) {
                result.add(new PhoneChapter(Integer.toString(ci), chapters.get(ci), null));
            }
        }
        return result;
    }

    private boolean explanationHashMatches(Long chapterId, String hash) {
        if (hash == null || hash.isBlank()) return false;
        return explanationRepository.findByChapterId(chapterId)
                .map(e -> sha256(e.getContent()).equalsIgnoreCase(hash.trim()))
                .orElse(false);
    }

    /** SHA-256 (hex) of the explanation exactly as stored and exported (§7.4). */
    static String sha256(String content) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256")
                    .digest((content == null ? "" : content).getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    /**
     * A rule and "*—— 手机上的修改（2026-12-29 10:20）——*" between the desktop's note and the
     * phone's (§7.3). Notes are Markdown (V14; the desktop renders them with react-markdown,
     * which shows no raw HTML), so the separator is Markdown too.
     */
    String mergeHeader(String editedAt) {
        String when = parseInstant(editedAt).map(t -> "（" + t.format(MERGE_TIME) + "）").orElse("");
        return MERGE_SEPARATOR + "\n\n*—— 手机上的修改" + when + "——*\n\n";
    }

    /** The desktop's note, then the phone's, cut to fit {@link MarkService#MAX_NOTE}. */
    static String merge(String current, String header, String mine) {
        String head = current + "\n\n" + header;
        if (head.length() + mine.length() <= MarkService.MAX_NOTE) return head + mine;
        int room = MarkService.MAX_NOTE - head.length() - TRUNCATED.length();
        String merged = head + (room > 0 ? mine.substring(0, room) : "") + TRUNCATED;
        return merged.length() > MarkService.MAX_NOTE ? merged.substring(0, MarkService.MAX_NOTE) : merged;
    }

    /** The phone's ISO instant as this computer's local time. */
    private Optional<LocalDateTime> parseInstant(String value) {
        if (value == null || value.isBlank()) return Optional.empty();
        try {
            return Optional.of(LocalDateTime.ofInstant(Instant.parse(value.trim()), clock.getZone()));
        } catch (RuntimeException e) {
            return Optional.empty();
        }
    }

    /** Notes are compared trimmed, with null as empty. */
    private static String text(String value) {
        return value == null ? "" : value.trim();
    }
}
