package main

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
)

// fakeRiverStopper records which stop calls ran and whether each had a
// deadline.
type fakeRiverStopper struct {
	softErr      error
	hardErr      error
	softCalls    int
	hardCalls    int
	hardDeadline bool
}

func (f *fakeRiverStopper) Stop(context.Context) error {
	f.softCalls++
	return f.softErr
}

func (f *fakeRiverStopper) StopAndCancel(ctx context.Context) error {
	f.hardCalls++
	_, f.hardDeadline = ctx.Deadline()
	return f.hardErr
}

func TestStopRiver_GracefulStopDoesNotCancelJobs(t *testing.T) {
	stopper := &fakeRiverStopper{}
	stopRiver(stopper, discardLogger())
	assert.Equal(t, 1, stopper.softCalls)
	assert.Equal(t, 0, stopper.hardCalls)
}

func TestStopRiver_EscalatesToCancelWhenJobsOutlastTheWindow(t *testing.T) {
	stopper := &fakeRiverStopper{softErr: context.DeadlineExceeded}
	stopRiver(stopper, discardLogger())
	assert.Equal(t, 1, stopper.softCalls)
	assert.Equal(t, 1, stopper.hardCalls)
	assert.True(t, stopper.hardDeadline, "the hard stop must have its own bound")
}

func TestStopRiver_HardStopFailureIsLoggedNotFatal(t *testing.T) {
	stopper := &fakeRiverStopper{softErr: context.DeadlineExceeded, hardErr: errors.New("still running")}
	stopRiver(stopper, discardLogger())
	assert.Equal(t, 1, stopper.hardCalls)
}

func TestRiverStopBudgetKeepsThePreviousThirtySeconds(t *testing.T) {
	assert.LessOrEqual(t, riverSoftStopTimeout+riverHardStopTimeout, 30*time.Second)
}
