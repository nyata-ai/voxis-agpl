package mai

import "strings"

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

// noSpaceLanguages are written without spaces between sentences, so merged
// phrase texts are joined without one.
var noSpaceLanguages = map[string]struct{}{"zh": {}, "yue": {}, "ja": {}, "th": {}}

// mergeTurns folds consecutive phrase-utterances of ONE piece into turns. It
// runs after the language remap, so a stray tag has already been relabelled
// and cannot survive as a word-level tag inside a merged turn. Each turn's
// language is the majority language of its words.
func mergeTurns(phrases []mappedUtterance) []mappedUtterance {
	turns := make([]mappedUtterance, 0, len(phrases))
	for i := range phrases {
		last := len(turns) - 1
		if last >= 0 && continuesTurn(&turns[last], &phrases[i]) {
			appendToTurn(&turns[last], &phrases[i])
			continue
		}
		turns = append(turns, phrases[i])
	}
	for i := range turns {
		turns[i].Language = majorityLanguage(turns[i])
	}
	return turns
}

// continuesTurn reports whether next extends turn: same speaker, a short gap,
// and the result stays within maxTurnWords.
func continuesTurn(turn, next *mappedUtterance) bool {
	if turn.Speaker != next.Speaker {
		return false
	}
	if next.Start-turn.End > turnBreakPauseSeconds {
		return false
	}
	return wordCount(turn)+wordCount(next) <= maxTurnWords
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

// wordCount is the number of words an utterance carries, falling back to its
// text when the provider sent no word timings.
func wordCount(u *mappedUtterance) int {
	if len(u.Words) > 0 {
		return len(u.Words)
	}
	return len(strings.Fields(u.Text))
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
