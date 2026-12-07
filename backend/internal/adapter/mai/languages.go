package mai

import "strings"

// minLanguageShare is the share of all words a language tag needs to be
// believed on its own.
//
// MAI auto-detects the language per phrase and mis-tags a steady trickle of
// short Indonesian phrases as Turkish, Malay, Spanish, Filipino, Welsh or
// Romanian (roughly 100-150 per podcast hour in the 2026-11 eval) while the
// TEXT is correct Indonesian. The reader draws a language-switch marker
// whenever consecutive turns' tags differ, so each stray tag would put two
// false switches on screen. A genuine second language in a recording clears 3%
// easily; the strays do not.
const minLanguageShare = 0.03

// alwaysKeptLanguages are believed at any share. English is the one language
// real Indonesian, Malaysian and Singaporean speech code-switches into in short
// bursts, so a single English phrase is far more likely real than a mis-tag.
var alwaysKeptLanguages = map[string]struct{}{"en": {}}

// requestedLanguageAliases maps a Voxis language code to the tag MAI uses for
// the same language when the two differ.
var requestedLanguageAliases = map[string]string{"tl": "fil"}

// remapStrayLanguages relabels implausible per-utterance language tags, in
// place, to the recording's dominant language.
//
// A tag is kept when its share of all words is at least minLanguageShare, when
// the submitter asked for that language, or when it is always believed (en).
// Every other tag becomes the dominant one — the tag with the most words, ties
// broken alphabetically. Word-level tags follow their utterance. Untagged
// utterances stay untagged.
func remapStrayLanguages(utterances []mappedUtterance, requested []string) {
	counts, total := languageWordCounts(utterances)
	if total == 0 {
		return
	}
	dominant := dominantLanguage(counts)
	keep := keptLanguages(counts, total, requested)

	for i := range utterances {
		lang := utterances[i].Language
		if lang == "" {
			continue
		}
		if _, ok := keep[lang]; ok {
			continue
		}
		utterances[i].Language = dominant
		for j := range utterances[i].Words {
			utterances[i].Words[j].Language = dominant
		}
	}
}

// languageWordCounts counts words per utterance language. An utterance with no
// word timings counts its whitespace-separated text instead, so it still
// carries weight.
func languageWordCounts(utterances []mappedUtterance) (counts map[string]int, total int) {
	counts = make(map[string]int, 4)
	for i := range utterances {
		if utterances[i].Language == "" {
			continue
		}
		n := len(utterances[i].Words)
		if n == 0 {
			n = len(strings.Fields(utterances[i].Text))
		}
		counts[utterances[i].Language] += n
		total += n
	}
	return counts, total
}

func dominantLanguage(counts map[string]int) string {
	best, bestCount := "", -1
	for lang, n := range counts {
		if n > bestCount || (n == bestCount && lang < best) {
			best, bestCount = lang, n
		}
	}
	return best
}

func keptLanguages(counts map[string]int, total int, requested []string) map[string]struct{} {
	keep := make(map[string]struct{}, len(counts)+len(requested)+1)
	for lang := range alwaysKeptLanguages {
		keep[lang] = struct{}{}
	}
	for _, raw := range requested {
		lang := normalizeLocale(raw)
		if alias, ok := requestedLanguageAliases[lang]; ok {
			lang = alias
		}
		if lang != "" {
			keep[lang] = struct{}{}
		}
	}
	for lang, n := range counts {
		if float64(n)/float64(total) >= minLanguageShare {
			keep[lang] = struct{}{}
		}
	}
	return keep
}
