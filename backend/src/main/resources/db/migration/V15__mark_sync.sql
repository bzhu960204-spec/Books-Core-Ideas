-- V15: Saved passages edited on the phone and sent back (two-way-marks-sync.md).
--
-- UID: permanent id both sides use to recognise the same passage; existing rows get one here,
--   and rows inserted by plain SQL get one from the default (the app always sets it).
-- DELETED_AT / DELETED_BY: deletions sent from the phone are soft ("recently deleted",
--   restorable for 30 days). Rows with DELETED_AT set are hidden everywhere else.
-- ANCHOR_STALE: the anchor was made against another version of the explanation; the
--   desktop relocates it the next time the chapter is opened.
-- SOURCE: where the passage was created ('desktop' or 'phone').

ALTER TABLE EXPLANATION_MARKS ADD COLUMN UID CHARACTER VARYING(36);
UPDATE EXPLANATION_MARKS SET UID = CAST(RANDOM_UUID() AS CHARACTER VARYING(36));
ALTER TABLE EXPLANATION_MARKS ALTER COLUMN UID SET DEFAULT CAST(RANDOM_UUID() AS CHARACTER VARYING(36));
ALTER TABLE EXPLANATION_MARKS ALTER COLUMN UID SET NOT NULL;
ALTER TABLE EXPLANATION_MARKS ADD CONSTRAINT UK_EXPLANATION_MARKS_UID UNIQUE (UID);

ALTER TABLE EXPLANATION_MARKS ADD COLUMN DELETED_AT TIMESTAMP(6);
ALTER TABLE EXPLANATION_MARKS ADD COLUMN DELETED_BY CHARACTER VARYING(16);
ALTER TABLE EXPLANATION_MARKS ADD COLUMN ANCHOR_STALE BOOLEAN DEFAULT FALSE NOT NULL;
ALTER TABLE EXPLANATION_MARKS ADD COLUMN SOURCE CHARACTER VARYING(16) DEFAULT 'desktop' NOT NULL;
