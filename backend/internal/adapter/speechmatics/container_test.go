package speechmatics

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/voxis/backend/internal/port"
)

// fakeContainer imitates Speechmatics' on-prem HTTP batch worker as its
// documentation describes it (deployments/container/batch-persistent-worker):
// POST /v2/jobs, GET /v2/jobs/{id}, the transcript GET, GET /live, and no
// DELETE, no ?wait parameter and no bearer credential. Shapes the docs leave
// open (the submit id field, the status casing and envelope) are set per test
// so both readings are covered.
type fakeContainer struct {
	t          *testing.T
	submitBody string // POST /v2/jobs response
	statusBody string // GET /v2/jobs/c-1 response
	transcript []byte

	mu       sync.Mutex
	requests []string // "METHOD path?query"
}

func (f *fakeContainer) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	f.requests = append(f.requests, r.Method+" "+r.URL.RequestURI())
	f.mu.Unlock()

	assert.Empty(f.t, r.Header.Get("Authorization"), "the container takes no bearer credential")
	if r.URL.Query().Has("wait") {
		// On-prem deployments do not support wait; refuse it loudly.
		http.Error(w, `{"detail":"unsupported parameter wait"}`, http.StatusBadRequest)
		return
	}

	switch {
	case r.Method == http.MethodPost && r.URL.Path == "/v2/jobs":
		assert.NoError(f.t, r.ParseMultipartForm(1<<20))
		w.WriteHeader(http.StatusCreated)
		_, _ = w.Write([]byte(f.submitBody)) //nolint:errcheck // test server
	case r.Method == http.MethodGet && r.URL.Path == "/v2/jobs/c-1":
		_, _ = w.Write([]byte(f.statusBody)) //nolint:errcheck // test server
	case r.Method == http.MethodGet && r.URL.Path == "/v2/jobs/c-1/transcript":
		assert.Equal(f.t, "json-v2", r.URL.Query().Get("format"))
		_, _ = w.Write(f.transcript) //nolint:errcheck // test server
	case r.Method == http.MethodGet && r.URL.Path == "/live":
		_, _ = w.Write([]byte(`{"live":true}`)) //nolint:errcheck // test server
	default:
		// DELETE /v2/jobs/{id}, GET /v2/jobs (listing) and anything else.
		f.t.Errorf("container received an unsupported request: %s %s", r.Method, r.URL.RequestURI())
		http.Error(w, `{"detail":"Method Not Allowed"}`, http.StatusMethodNotAllowed)
	}
}

func (f *fakeContainer) seen() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]string(nil), f.requests...)
}

func newContainerClient(t *testing.T, fake *fakeContainer) *Client {
	t.Helper()
	srv := httptest.NewServer(fake)
	t.Cleanup(srv.Close)
	base := append(spoolOpts(t), WithHTTPClient(srv.Client()))
	c, err := NewClient(Config{APIURL: srv.URL, Mode: ModeContainer}, base...)
	require.NoError(t, err)
	return c
}

func codeSwitchedTranscript(t *testing.T) []byte {
	t.Helper()
	raw, err := os.ReadFile(filepath.Join("testdata", "code_switched.json"))
	require.NoError(t, err)
	return raw
}

// The whole job lifecycle against the container: submit, poll, fetch the
// transcript, delete, confirm the delete, and the startup probe. Run once per
// documented-or-plausible response shape.
func TestContainer_FullLifecycle(t *testing.T) {
	cases := []struct {
		name       string
		submitBody string
		statusBody string
	}{
		{"saas shapes", `{"id":"c-1"}`, `{"job":{"id":"c-1","status":"done"}}`},
		{"job_id and upper-case DONE", `{"job_id":"c-1"}`, `{"job":{"id":"c-1","status":"DONE","request_id":"r-9"}}`},
		{"flat status body", `{"job_id":"c-1"}`, `{"id":"c-1","status":"DONE","request_id":"r-9"}`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			fake := &fakeContainer{t: t, submitBody: tc.submitBody, statusBody: tc.statusBody,
				transcript: codeSwitchedTranscript(t)}
			c := newContainerClient(t, fake)
			ctx := context.Background()

			require.NoError(t, c.CheckAuth(ctx))

			token, _ := stage(t, c, "wav-bytes")
			jobID, err := c.Submit(ctx, port.TranscriptionRequest{AudioURL: token, Diarization: true})
			require.NoError(t, err)
			assert.Equal(t, "c-1", jobID)

			result, err := c.GetStatus(ctx, jobID)
			require.NoError(t, err)
			assert.Equal(t, "done", result.Status)
			assert.Equal(t, "Jadi kita review kontraknya. Okay, siap.", result.FullTranscript)

			require.NoError(t, c.Delete(ctx, jobID), "delete is a no-op success on the container")
			require.NoError(t, c.ConfirmDeleted(ctx, jobID))

			assert.Equal(t, []string{
				"GET /live",
				"POST /v2/jobs",
				"GET /v2/jobs/c-1",
				"GET /v2/jobs/c-1/transcript?format=json-v2",
			}, fake.seen(), "no DELETE, no wait parameter, no job listing")
		})
	}
}

func TestContainer_RunningMapsToProcessing(t *testing.T) {
	fake := &fakeContainer{t: t, statusBody: `{"id":"c-1","status":"RUNNING"}`}
	result, err := newContainerClient(t, fake).GetStatus(context.Background(), "c-1")
	require.NoError(t, err)
	assert.Equal(t, "processing", result.Status)
}

// A flat body with no status is still a fetch failure, not a status: the
// fallback must not let an empty answer drive a terminal decision.
func TestContainer_StatusBodyWithoutStatusIsAFetchError(t *testing.T) {
	fake := &fakeContainer{t: t, statusBody: `{"id":"c-1","request_id":"r-9"}`}
	_, err := newContainerClient(t, fake).GetStatus(context.Background(), "c-1")
	require.Error(t, err)
}

// The server-side wait is SaaS-only, so WaitForResult answers at once with an
// error (the wait worker then leaves the job to the poller) and sends nothing.
func TestContainer_WaitForResultDefersToThePoller(t *testing.T) {
	fake := &fakeContainer{t: t}
	_, err := newContainerClient(t, fake).WaitForResult(context.Background(), "c-1", 30*time.Second)
	require.ErrorIs(t, err, errContainerNoWait)
	assert.Empty(t, fake.seen())
}

// The flat-body fallback is container-only: SaaS keeps treating a body without
// the {"job": ...} envelope as unusable.
func TestSaaS_FlatStatusBodyIsStillAFetchError(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"id":"sm-1","status":"done"}`)) //nolint:errcheck // test server
	}))
	defer srv.Close()

	_, err := newTestClient(t, srv).GetStatus(context.Background(), "sm-1")
	require.Error(t, err)
}
