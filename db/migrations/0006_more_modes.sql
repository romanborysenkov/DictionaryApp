-- Stage 5: three more practice modes — matching pairs, building a sentence from words, filling the gap.
ALTER TABLE review_log DROP CONSTRAINT review_log_mode_check;
ALTER TABLE review_log ADD CONSTRAINT review_log_mode_check
    CHECK (mode IN ('flashcard', 'type', 'choice', 'listen', 'pairs', 'build', 'cloze'));
