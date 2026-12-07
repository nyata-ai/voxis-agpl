package worker

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"testing"
	"time"

	"github.com/riverqueue/river"
	"github.com/riverqueue/river/rivertype"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/voxis/backend/internal/domain"
	"github.com/voxis/backend/internal/port"
	"github.com/voxis/backend/internal/service"
)

func TestOSSSummarizeWorkerUsesConfiguredJobTimeout(t *testing.T) {
	configured := NewSummarizeWorker(nil, nil, nil, nil, nil, nil, WithSummaryJobTimeout(time.Hour))
	assert.Equal(t, time.Hour, configured.Timeout(nil))

	defaultWorker := NewSummarizeWorker(nil, nil, nil, nil, nil, nil)
	assert.Equal(t, 10*time.Minute, defaultWorker.Timeout(nil))
}

func TestOSSMergeStructuredSourceChunkResultsPreservesItemBudgets(t *testing.T) {
	source := ossFiveChunkSummarySource()
	cases := []struct {
		name        string
		summaryType string
		payload     func(testing.TB, string, int) string
	}{
		{name: "action items", summaryType: domain.SummaryTypeActionItems, payload: ossActionItemPayload},
		{name: "questions and answers", summaryType: domain.SummaryTypeQAndA, payload: ossQuestionAnswerPayload},
	}

	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			results := make([]*port.SummaryResult, 0, len(source.Chunks))
			for index := range source.Chunks {
				results = append(results, &port.SummaryResult{Content: testCase.payload(t, source.Segments[index].ID, 6)})
			}

			merged, err := mergeStructuredSourceChunkResults(testCase.summaryType, source, results)
			require.NoError(t, err)
			itemIDs := ossMergedItemIDs(t, testCase.summaryType, merged.StructuredContent)
			assert.Len(t, itemIDs, 30)
			assert.Equal(t, "c1-i1", itemIDs[0])
			assert.Equal(t, "c5-i6", itemIDs[29])
		})
	}
}

func ossFiveChunkSummarySource() *service.SummarySource {
	segmentIDs := []string{"u000001", "u000002", "u000003", "u000004", "u000005"}
	source := &service.SummarySource{Version: service.SummarySourceVersion}
	for index, segmentID := range segmentIDs {
		source.Segments = append(source.Segments, service.SummarySourceSegment{ID: segmentID, Text: "Source evidence."})
		source.Chunks = append(source.Chunks, service.SummarySourceChunk{Index: index, SegmentIDs: []string{segmentID}})
	}
	return source
}

func ossActionItemPayload(t testing.TB, citationID string, count int) string {
	t.Helper()
	items := make([]domain.StructuredSummaryActionItem, 0, count)
	for index := 0; index < count; index++ {
		items = append(items, domain.StructuredSummaryActionItem{
			ID:          fmt.Sprintf("item-%d", index+1),
			Kind:        domain.SummaryActionKindActionItem,
			Text:        fmt.Sprintf("Action %d.", index+1),
			CitationIDs: []string{citationID},
		})
	}
	encoded, err := json.Marshal(domain.StructuredActionItemsSummary{
		SchemaVersion:  domain.StructuredSummarySchemaVersion,
		MatrixLanguage: "en",
		Items:          items,
	})
	require.NoError(t, err)
	return string(encoded)
}

func ossQuestionAnswerPayload(t testing.TB, citationID string, count int) string {
	t.Helper()
	items := make([]domain.StructuredSummaryQuestionAnswer, 0, count)
	for index := 0; index < count; index++ {
		items = append(items, domain.StructuredSummaryQuestionAnswer{
			ID:           fmt.Sprintf("item-%d", index+1),
			Question:     fmt.Sprintf("Question %d?", index+1),
			Answer:       fmt.Sprintf("Answer %d.", index+1),
			AnswerStatus: domain.SummaryAnswerStatusAnswered,
			CitationIDs:  []string{citationID},
		})
	}
	encoded, err := json.Marshal(domain.StructuredQuestionAndAnswerSummary{
		SchemaVersion:  domain.StructuredSummarySchemaVersion,
		MatrixLanguage: "en",
		Items:          items,
	})
	require.NoError(t, err)
	return string(encoded)
}

func ossMergedItemIDs(t testing.TB, summaryType string, raw []byte) []string {
	t.Helper()
	parsed, err := service.ParseStructuredSummary(summaryType, raw)
	require.NoError(t, err)
	if parsed.ActionItems != nil {
		itemIDs := make([]string, 0, len(parsed.ActionItems.Items))
		for _, item := range parsed.ActionItems.Items {
			itemIDs = append(itemIDs, item.ID)
		}
		return itemIDs
	}
	require.NotNil(t, parsed.QAndA)
	itemIDs := make([]string, 0, len(parsed.QAndA.Items))
	for _, item := range parsed.QAndA.Items {
		itemIDs = append(itemIDs, item.ID)
	}
	return itemIDs
}

// ossCtxCheckingSummaryRepo fails reads and writes on a done context, as the
// PostgreSQL repository does. Only GetByID and Update are implemented; the
// embedded interface is nil, so any other call panics and fails the test.
type ossCtxCheckingSummaryRepo struct {
	port.SummaryRepository
	summary *domain.Summary
}

func (r *ossCtxCheckingSummaryRepo) GetByID(ctx context.Context, _ string) (*domain.Summary, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	return r.summary.Clone(), nil
}

func (r *ossCtxCheckingSummaryRepo) Update(ctx context.Context, summary *domain.Summary) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	r.summary = summary.Clone()
	return nil
}

func ossLastAttemptJob(attempt, maxAttempts int) *river.Job[SummarizeJobArgs] {
	return &river.Job[SummarizeJobArgs]{
		JobRow: &rivertype.JobRow{ID: 1, Attempt: attempt, MaxAttempts: maxAttempts},
		Args:   SummarizeJobArgs{SummaryID: "summary-1", TranscriptionID: "transcription-1", OrgID: "org-1"},
	}
}

func ossFailureTestWorker(repo *ossCtxCheckingSummaryRepo) *SummarizeWorker {
	summarySvc := service.NewSummaryService(repo, nil, nil, nil, nil)
	return NewSummarizeWorker(repo, nil, nil, nil, summarySvc, nil)
}

// When River's job timeout cancels the last attempt, the failure must still
// be written; otherwise the summary stays pending with no job left to end it.
func TestOSSSummarizeWorkerLastAttemptTimeoutMarksFailed(t *testing.T) {
	repo := &ossCtxCheckingSummaryRepo{summary: &domain.Summary{ID: "summary-1", Status: domain.SummaryStatusPending}}
	worker := ossFailureTestWorker(repo)

	jobCtx, cancelJob := context.WithCancel(context.Background())
	cancelJob()
	err := worker.maybeFailOnLastAttempt(jobCtx, ossLastAttemptJob(defaultMaxAttempts, 0), "summary-1",
		fmt.Errorf("gemma: call local runtime: %w", context.DeadlineExceeded), slog.Default())

	var cancelErr *river.JobCancelError
	require.ErrorAs(t, err, &cancelErr)
	assert.Equal(t, domain.SummaryStatusFailed, repo.summary.Status)
	assert.Contains(t, repo.summary.ErrorMessage, "deadline exceeded")
}

// A job queued before the attempt limit went from 3 to 5 still carries
// MaxAttempts 3; its third failure must mark the summary failed.
func TestOSSSummarizeWorkerHonoursJobMaxAttempts(t *testing.T) {
	repo := &ossCtxCheckingSummaryRepo{summary: &domain.Summary{ID: "summary-1", Status: domain.SummaryStatusPending}}
	worker := ossFailureTestWorker(repo)

	err := worker.maybeFailOnLastAttempt(context.Background(), ossLastAttemptJob(3, 3), "summary-1",
		fmt.Errorf("connection refused"), slog.Default())

	var cancelErr *river.JobCancelError
	require.ErrorAs(t, err, &cancelErr)
	assert.Equal(t, domain.SummaryStatusFailed, repo.summary.Status)
}

func TestOSSSummarizeWorkerEarlierAttemptStaysPending(t *testing.T) {
	repo := &ossCtxCheckingSummaryRepo{summary: &domain.Summary{ID: "summary-1", Status: domain.SummaryStatusPending}}
	worker := ossFailureTestWorker(repo)

	err := worker.maybeFailOnLastAttempt(context.Background(), ossLastAttemptJob(2, defaultMaxAttempts), "summary-1",
		fmt.Errorf("connection refused"), slog.Default())

	var cancelErr *river.JobCancelError
	assert.NotErrorAs(t, err, &cancelErr)
	assert.Equal(t, domain.SummaryStatusPending, repo.summary.Status)
}

func TestOSSSummaryRetryDelayGrowsAndStaysBounded(t *testing.T) {
	assert.Equal(t, time.Minute, summaryRetryDelay(1, 0))
	assert.Equal(t, 2*time.Minute, summaryRetryDelay(2, 0))
	assert.Equal(t, 8*time.Minute, summaryRetryDelay(4, 0))
	assert.Equal(t, 12*time.Minute, summaryRetryDelay(4, 1), "jitter adds at most half")
	assert.Equal(t, summaryRetryDelay(defaultMaxAttempts, 1), summaryRetryDelay(99, 1), "attempt is capped")
	assert.Equal(t, time.Minute, summaryRetryDelay(0, 0))
}

func TestOSSSummarizeJobArgsInsertOpts(t *testing.T) {
	opts := SummarizeJobArgs{}.InsertOpts()
	assert.Equal(t, "summarization", opts.Queue)
	assert.Equal(t, defaultMaxAttempts, opts.MaxAttempts)
	assert.Equal(t, 5, opts.MaxAttempts)
}
