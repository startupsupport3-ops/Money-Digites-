import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AuthUserLike,
  EMAIL_VERIFICATION_REQUIRED_MESSAGE,
  registerWithEmailVerification,
  requiresEmailVerification,
  resendVerificationEmailForUser,
  sendCloudPasswordReset,
  signInWithEmailVerificationCheck,
} from '../src/services/emailAuthFlow';
import { mapFirebaseAuthError } from '../src/services/userFirestoreDb';

interface MockFirebaseUser extends AuthUserLike {
  passwordHashStoredByFirebase: string;
}

function createMockFirebaseAuthBackend() {
  const usersByEmail = new Map<string, MockFirebaseUser>();
  const verificationEmailsSent: string[] = [];
  const passwordResetEmailsSent: string[] = [];
  let currentUser: MockFirebaseUser | null = null;
  let uidCounter = 1;

  const deps = {
    createUser: async (email: string, password: string) => {
      const normalized = email.toLowerCase();
      if (usersByEmail.has(normalized)) {
        const err: any = new Error('Email already in use');
        err.code = 'auth/email-already-in-use';
        throw err;
      }
      const userObj: MockFirebaseUser = {
        uid: `uid-${uidCounter++}`,
        email,
        displayName: null,
        emailVerified: false,
        providerData: [{ providerId: 'password' }],
        passwordHashStoredByFirebase: `scrypt:${password.length}`, // Firebase server-side hash only
        reload: async () => {
          const latest = usersByEmail.get(normalized);
          if (latest) {
            userObj.emailVerified = latest.emailVerified;
            userObj.displayName = latest.displayName;
          }
        },
      };
      usersByEmail.set(normalized, userObj);
      currentUser = userObj;
      return { user: userObj };
    },
    signIn: async (email: string, _password: string) => {
      const normalized = email.toLowerCase();
      const found = usersByEmail.get(normalized);
      if (!found) {
        const err: any = new Error('User not found');
        err.code = 'auth/invalid-credential';
        throw err;
      }
      currentUser = found;
      return { user: found };
    },
    updateDisplayName: async (user: MockFirebaseUser, displayName: string) => {
      user.displayName = displayName;
    },
    sendVerification: async (user: MockFirebaseUser) => {
      if (!user.email) throw new Error('Missing user email');
      verificationEmailsSent.push(user.email);
    },
    sendResetEmail: async (email: string) => {
      const normalized = email.toLowerCase();
      if (!usersByEmail.has(normalized)) {
        const err: any = new Error('User not found');
        err.code = 'auth/user-not-found';
        throw err;
      }
      passwordResetEmailsSent.push(email);
    },
    mapError: (err: unknown) => mapFirebaseAuthError(err, 'email'),
  };

  const simulateUserClicksEmailVerificationLink = (email: string) => {
    const u = usersByEmail.get(email.toLowerCase());
    if (!u) throw new Error('User missing');
    u.emailVerified = true;
  };

  return {
    deps,
    usersByEmail,
    verificationEmailsSent,
    passwordResetEmailsSent,
    getCurrentUser: () => currentUser,
    simulateUserClicksEmailVerificationLink,
  };
}

test('1-5: first-time registration sends verification, blocks unverified login, activates after verification, and never repeats verification on subsequent logins', async () => {
  const backend = createMockFirebaseAuthBackend();

  // Reject missing full name on first-time registration
  const missingName = await registerWithEmailVerification(backend.deps, {
    fullName: '   ',
    email: 'ananya@example.com',
    password: 'StrongPassword123',
  });
  assert.equal(missingName.success, false);
  assert.equal(missingName.verificationRequired, false);
  assert.match(missingName.error || '', /full name/i);
  assert.equal(backend.verificationEmailsSent.length, 0);

  // 1. First-time registration with Full Name, Email & Password
  const regRes = await registerWithEmailVerification(backend.deps, {
    fullName: 'Ananya Sharma',
    email: 'ananya@example.com',
    password: 'StrongPassword123',
  });
  assert.equal(regRes.success, false, 'Must block workspace access until email is verified');
  assert.equal(regRes.verificationRequired, true);
  assert.equal(regRes.message, EMAIL_VERIFICATION_REQUIRED_MESSAGE);
  assert.equal(regRes.user?.displayName, 'Ananya Sharma');
  assert.deepEqual(backend.verificationEmailsSent, ['ananya@example.com']);

  // Plaintext password never present in serialized auth result
  assert.equal(JSON.stringify(regRes).includes('StrongPassword123'), false);

  // 2. Resend Verification Email option sends another verification link cleanly
  const resendRes = await resendVerificationEmailForUser(backend.deps, regRes.user);
  assert.equal(resendRes.success, true);
  assert.equal(resendRes.alreadyVerified, false);
  assert.deepEqual(backend.verificationEmailsSent, ['ananya@example.com', 'ananya@example.com']);

  // 3. Login BEFORE verification MUST be blocked and must NOT spam extra verification emails
  const preVerifyLogin = await signInWithEmailVerificationCheck(backend.deps, {
    email: 'ananya@example.com',
    password: 'StrongPassword123',
  });
  assert.equal(preVerifyLogin.success, false);
  assert.equal(preVerifyLogin.verificationRequired, true);
  assert.equal(preVerifyLogin.error, EMAIL_VERIFICATION_REQUIRED_MESSAGE);
  assert.equal(
    backend.verificationEmailsSent.length,
    2,
    'Login attempt while unverified must not auto-send repeated verification emails'
  );

  // 4. User verifies email -> login AFTER verification succeeds and activates account
  backend.simulateUserClicksEmailVerificationLink('ananya@example.com');
  const postVerifyLogin = await signInWithEmailVerificationCheck(backend.deps, {
    email: 'ananya@example.com',
    password: 'StrongPassword123',
  });
  assert.equal(postVerifyLogin.success, true);
  assert.equal(postVerifyLogin.verificationRequired, false);
  assert.equal(postVerifyLogin.user?.emailVerified, true);

  // Resend check on an already verified user reports alreadyVerified without sending duplicate email
  const resendAfterVerify = await resendVerificationEmailForUser(
    backend.deps,
    postVerifyLogin.user
  );
  assert.equal(resendAfterVerify.success, true);
  assert.equal(resendAfterVerify.alreadyVerified, true);
  assert.equal(backend.verificationEmailsSent.length, 2);

  // 5. Subsequent login of already verified user succeeds cleanly without verification prompt or email
  const repeatLogin = await signInWithEmailVerificationCheck(backend.deps, {
    email: 'ananya@example.com',
    password: 'StrongPassword123',
  });
  assert.equal(repeatLogin.success, true);
  assert.equal(repeatLogin.verificationRequired, false);
  assert.equal(backend.verificationEmailsSent.length, 2);
});

test('6: Forgot Password validates email and sends reset link', async () => {
  const backend = createMockFirebaseAuthBackend();
  await registerWithEmailVerification(backend.deps, {
    fullName: 'Vikram Rao',
    email: 'vikram@example.com',
    password: 'Password999',
  });

  const invalidEmailRes = await sendCloudPasswordReset(backend.deps, 'not-an-email');
  assert.equal(invalidEmailRes.success, false);
  assert.match(invalidEmailRes.error || '', /valid/i);

  const resetRes = await sendCloudPasswordReset(backend.deps, 'vikram@example.com');
  assert.equal(resetRes.success, true);
  assert.match(resetRes.message || '', /Password reset email sent/i);
  assert.deepEqual(backend.passwordResetEmailsSent, ['vikram@example.com']);
});

test('7: Continue with Google accounts are never blocked by Email/Password verification gate', () => {
  const googleUserVerified: AuthUserLike = {
    uid: 'google-uid-1',
    email: 'family@gmail.com',
    displayName: 'Family Member',
    emailVerified: true,
    providerData: [{ providerId: 'google.com' }],
    reload: async () => {},
  };
  const googleProviderUserEdgeCase: AuthUserLike = {
    uid: 'google-uid-2',
    email: 'workspace-user@customdomain.org',
    displayName: 'Workspace User',
    emailVerified: false,
    providerData: [{ providerId: 'google.com' }],
    reload: async () => {},
  };
  const unverifiedPasswordUser: AuthUserLike = {
    uid: 'pw-uid-1',
    email: 'newuser@example.com',
    displayName: 'New User',
    emailVerified: false,
    providerData: [{ providerId: 'password' }],
    reload: async () => {},
  };
  const verifiedPasswordUser: AuthUserLike = {
    uid: 'pw-uid-2',
    email: 'existing@example.com',
    displayName: 'Existing User',
    emailVerified: true,
    providerData: [{ providerId: 'password' }],
    reload: async () => {},
  };

  assert.equal(requiresEmailVerification(googleUserVerified), false);
  assert.equal(requiresEmailVerification(googleProviderUserEdgeCase), false);
  assert.equal(requiresEmailVerification(unverifiedPasswordUser), true);
  assert.equal(requiresEmailVerification(verifiedPasswordUser), false);
});
