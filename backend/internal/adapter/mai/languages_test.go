package mai

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

// utt builds an utterance of n words tagged lang.
func utt(lang string, n int) mappedUtterance {
	words := make([]mappedWord, n)
	for i := range words {
		words[i] = mappedWord{Word: "w", Language: lang}
	}
	return mappedUtterance{Language: lang, Text: strings.Repeat("w ", n), Words: words}
}

func languagesOf(utts []mappedUtterance) []string {
	out := make([]string, len(utts))
	for i := range utts {
		out[i] = utts[i].Language
	}
	return out
}

func TestRemapStrayLanguages(t *testing.T) {
	tests := []struct {
		name      string
		utts      []mappedUtterance
		requested []string
		want      []string
	}{
		{
			name: "stray tags under 3% become the dominant language",
			utts: []mappedUtterance{utt("id", 100), utt("tr", 2), utt("id", 50), utt("ms", 1), utt("cy", 1)},
			want: []string{"id", "id", "id", "id", "id"},
		},
		{
			name: "English is kept at any share",
			utts: []mappedUtterance{utt("id", 200), utt("en", 1)},
			want: []string{"id", "en"},
		},
		{
			name: "a real second language at or above 3% is kept",
			utts: []mappedUtterance{utt("id", 97), utt("zh", 3)},
			want: []string{"id", "zh"},
		},
		{
			name:      "a requested language is kept at any share",
			utts:      []mappedUtterance{utt("id", 200), utt("ms", 1)},
			requested: []string{"id", "ms"},
			want:      []string{"id", "ms"},
		},
		{
			name:      "Voxis tl keeps MAI's fil",
			utts:      []mappedUtterance{utt("en", 300), utt("fil", 1)},
			requested: []string{"tl"},
			want:      []string{"en", "fil"},
		},
		{
			name: "untagged utterances stay untagged",
			utts: []mappedUtterance{utt("id", 100), utt("", 5), utt("ro", 1)},
			want: []string{"id", "", "id"},
		},
		{
			name: "dominant ties break alphabetically",
			utts: []mappedUtterance{utt("id", 50), utt("ms", 50), utt("tr", 1)},
			want: []string{"id", "ms", "id"},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			remapStrayLanguages(tt.utts, tt.requested)
			assert.Equal(t, tt.want, languagesOf(tt.utts))
			for _, u := range tt.utts {
				for _, w := range u.Words {
					assert.Equal(t, u.Language, w.Language, "word tags follow their utterance")
				}
			}
		})
	}
}

func TestRemapStrayLanguages_NoTagsIsANoop(t *testing.T) {
	utts := []mappedUtterance{utt("", 3)}
	remapStrayLanguages(utts, nil)
	assert.Equal(t, []string{""}, languagesOf(utts))
	remapStrayLanguages(nil, nil)
}
