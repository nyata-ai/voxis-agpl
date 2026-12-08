package mai

import (
	"strings"
	"unicode/utf8"
)

// MAI returns one phrase per sentence or so. Shown one per row, a five-minute
// answer becomes forty rows, which bloats the reader, the PDF and the summary
// prompt, and dilutes speaker attribution. Consecutive phrases are therefore
// merged into turns, with the same break signals the Speechmatics mapper uses
// (adapter/speechmatics/mapper.go): a speaker change, a pause, or a size cap.

// turnBreakPauseSeconds is the silence between two phrases that starts a new
// turn even when the same speaker carries on. Same value and reasoning as the
// Speechmatics mapper's utteranceBreakPauseSeconds: long enough that normal
// between-sentence gaps do not fragment an answer, short enough that a
// narrator drawing breath between thoughts starts a new paragraph.
const turnBreakPauseSeconds = 1.5

// maxTurnWords caps a merged turn, so continuous speech with no pause still
// breaks into readable paragraphs (about 45 seconds of speech). A single
// phrase longer than this is kept whole: phrases are never split.
const maxTurnWords = 120

// maxTurnRunes caps a merged turn's text length. maxTurnWords alone does not
// bound it: without word timings a Chinese, Japanese or Thai phrase has no
// spaces and counts as one "word", so a "120-word" turn can be 120 whole
// phrases of any length, rebuilt by string concatenation on every merge. 2,000
// runes sits well above 120 words of Latin-script text (about 800 runes), so
// it only bites when word counting cannot. As with words, a single longer
// phrase is kept whole; the joining spaces are not counted.
const maxTurnRunes = 2000

// turnSize is the running word and rune count of a turn, kept alongside it so
// merging never recounts the growing text.
type turnSize struct {
	words int
	runes int
}

// noSpaceLanguages are written without spaces between sentences, so merged
// phrase texts are joined without one.
var noSpaceLanguages = map[string]struct{}{"zh": {}, "yue": {}, "ja": {}, "th": {}}

// mergeTurns folds consecutive phrase-utterances of ONE piece into turns. It
// runs after the language remap, so a stray tag has already been relabelled
// and cannot survive as a word-level tag inside a merged turn. Each turn's
// language is the majority language of its words.
func mergeTurns(phrases []mappedUtterance) []mappedUtterance {
	turns := make([]mappedUtterance, 0, len(phrases))
	sizes := make([]turnSize, 0, len(phrases))
	for i := range phrases {
		size := sizeOf(&phrases[i])
		last := len(turns) - 1
		if last >= 0 && continuesTurn(&turns[last], sizes[last], &phrases[i], size) {
			appendToTurn(&turns[last], &phrases[i])
			sizes[last].words += size.words
			sizes[last].runes += size.runes
			continue
		}
		turns = append(turns, phrases[i])
		sizes = append(sizes, size)
	}
	for i := range turns {
		turns[i].Language = majorityLanguage(turns[i])
	}
	return turns
}

// continuesTurn reports whether next extends turn: same speaker, a short gap,
// and the result stays within maxTurnWords and maxTurnRunes.
func continuesTurn(turn *mappedUtterance, turnSz turnSize, next *mappedUtterance, nextSz turnSize) bool {
	if turn.Speaker != next.Speaker {
		return false
	}
	if next.Start-turn.End > turnBreakPauseSeconds {
		return false
	}
	if turnSz.runes+nextSz.runes > maxTurnRunes {
		return false
	}
	return turnSz.words+nextSz.words <= maxTurnWords
}

func appendToTurn(turn, next *mappedUtterance) {
	separator := " "
	if _, ok := noSpaceLanguages[next.Language]; ok {
		separator = ""
	}
	switch {
	case turn.Text == "":
		turn.Text = next.Text
	case next.Text != "":
		turn.Text += separator + next.Text
	}
	turn.Words = append(turn.Words, next.Words...)
	if next.End > turn.End {
		turn.End = next.End
	}
}

// sizeOf measures one phrase: its word count, falling back to its text when
// the provider sent no word timings, and its text length in runes.
func sizeOf(u *mappedUtterance) turnSize {
	words := len(u.Words)
	if words == 0 {
		words = len(strings.Fields(u.Text))
	}
	return turnSize{words: words, runes: utf8.RuneCountInString(u.Text)}
}

// majorityLanguage returns the most common word language in a turn, ties
// broken alphabetically. A turn with no tagged words (no word timings) keeps
// the language it already had.
func majorityLanguage(turn mappedUtterance) string {
	counts := make(map[string]int, 4)
	for i := range turn.Words {
		if turn.Words[i].Language != "" {
			counts[turn.Words[i].Language]++
		}
	}
	if len(counts) == 0 {
		return turn.Language
	}
	return dominantLanguage(counts)
}
