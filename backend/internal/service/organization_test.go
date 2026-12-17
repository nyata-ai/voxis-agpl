package service

import (
	"bytes"
	"context"
	"errors"
	"log/slog"
	"strings"
	"testing"

	"github.com/voxis/backend/internal/domain"
	"github.com/voxis/backend/internal/port"
)

type fakeOrgRepo struct {
	port.OrganizationRepository
	created *domain.Organization
}

func (r *fakeOrgRepo) Create(_ context.Context, org *domain.Organization) error {
	org.ID = "org-1"
	r.created = org
	return nil
}

type fakeFirstLoginUserRepo struct {
	port.UserRepository
	created *domain.User
}

func (r *fakeFirstLoginUserRepo) Exists(context.Context, string) (bool, error) { return false, nil }

func (r *fakeFirstLoginUserRepo) Create(_ context.Context, user *domain.User) error {
	r.created = user
	return nil
}

// First login must not write the email, or the slug derived from its local
// part, to the logs.
func TestCreateUserWithOrg_DoesNotLogEmailDerivedData(t *testing.T) {
	var logs bytes.Buffer
	logger := slog.New(slog.NewTextHandler(&logs, nil))
	orgs := &fakeOrgRepo{}
	users := &fakeFirstLoginUserRepo{}
	svc := NewOrganizationService(orgs, users, nil, logger)

	claims := &port.TokenClaims{Subject: "sub-1", Email: "jane.q.private@example.test", Name: "Jane"}
	user, org, err := svc.CreateUserWithOrg(context.Background(), claims)
	if err != nil {
		t.Fatalf("CreateUserWithOrg: %v", err)
	}
	if user == nil || org == nil || orgs.created == nil || users.created == nil {
		t.Fatal("expected the user and organization to be created")
	}
	if !strings.Contains(org.Slug, "jane-q-private") {
		t.Fatalf("test premise: slug %q should derive from the email local part", org.Slug)
	}

	out := logs.String()
	if !strings.Contains(out, "created organization") || !strings.Contains(out, "org_id=org-1") {
		t.Fatalf("expected the organization creation to be logged by ID, got:\n%s", out)
	}
	for _, leaked := range []string{"jane", org.Slug, "example.test"} {
		if strings.Contains(strings.ToLower(out), leaked) {
			t.Errorf("log output contains email-derived %q:\n%s", leaked, out)
		}
	}
}

// lockingUserRepo adds a provisioning lock to the first-login fake and records
// how it was used.
type lockingUserRepo struct {
	fakeFirstLoginUserRepo
	lockErr  error
	subjects []string
	held     bool
	created  bool // a user was created while the lock was held
}

func (r *lockingUserRepo) WithProvisioningLock(ctx context.Context, subject string, fn func(context.Context) error) error {
	r.subjects = append(r.subjects, subject)
	if r.lockErr != nil {
		return r.lockErr
	}
	r.held = true
	defer func() { r.held = false }()
	return fn(ctx)
}

func (r *lockingUserRepo) Create(ctx context.Context, user *domain.User) error {
	r.created = r.held
	return r.fakeFirstLoginUserRepo.Create(ctx, user)
}

func TestCreateUserWithOrg_NewUser_ProvisionsUnderLock(t *testing.T) {
	users := &lockingUserRepo{}
	svc := NewOrganizationService(&fakeOrgRepo{}, users, nil, slog.New(slog.DiscardHandler))

	claims := &port.TokenClaims{Subject: "sub-lock", Email: "user@example.test", Name: "User"}
	user, org, err := svc.CreateUserWithOrg(context.Background(), claims)
	if err != nil {
		t.Fatalf("CreateUserWithOrg: %v", err)
	}
	if user == nil || org == nil || user.OrganizationID != org.ID {
		t.Fatal("expected the user to be created in the new organization")
	}
	if len(users.subjects) != 1 || users.subjects[0] != "sub-lock" {
		t.Fatalf("lock subjects = %v, want [sub-lock]", users.subjects)
	}
	if !users.created {
		t.Fatal("the user must be created while the provisioning lock is held")
	}
}

func TestCreateUserWithOrg_LockError_CreatesNothing(t *testing.T) {
	lockErr := errors.New("lock wait timed out")
	orgs := &fakeOrgRepo{}
	users := &lockingUserRepo{lockErr: lockErr}
	svc := NewOrganizationService(orgs, users, nil, slog.New(slog.DiscardHandler))

	claims := &port.TokenClaims{Subject: "sub-lock", Email: "user@example.test", Name: "User"}
	_, _, err := svc.CreateUserWithOrg(context.Background(), claims)
	if !errors.Is(err, lockErr) {
		t.Fatalf("err = %v, want %v", err, lockErr)
	}
	if orgs.created != nil || users.fakeFirstLoginUserRepo.created != nil {
		t.Fatal("nothing may be created when the lock cannot be taken")
	}
}
