export const EMAIL_VERIFICATION_REQUIRED_MESSAGE =
  'Please verify your email before continuing.';

export interface AuthProviderInfoLike {
  providerId?: string | null;
}

export interface AuthUserLike {
  uid: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
  providerData?: Array<AuthProviderInfoLike | null> | null;
  reload: () => Promise<void>;
}

export interface EmailAuthFlowDeps<TUser extends AuthUserLike = AuthUserLike> {
  createUser: (email: string, password: string) => Promise<{ user: TUser }>;
  signIn: (email: string, password: string) => Promise<{ user: TUser }>;
  updateDisplayName: (user: TUser, displayName: string) => Promise<void>;
  sendVerification: (user: TUser, continueUrl?: string) => Promise<void>;
  sendResetEmail: (email: string, continueUrl?: string) => Promise<void>;
  mapError: (err: unknown) => string;
}

export interface EmailRegistrationResult<TUser extends AuthUserLike = AuthUserLike> {
  success: boolean;
  verificationRequired: boolean;
  user?: TUser;
  message?: string;
  error?: string;
}

export interface EmailSignInResult<TUser extends AuthUserLike = AuthUserLike> {
  success: boolean;
  verificationRequired: boolean;
  user?: TUser;
  error?: string;
}

export interface VerificationResendResult {
  success: boolean;
  alreadyVerified?: boolean;
  message?: string;
  error?: string;
}

export interface PasswordResetResult {
  success: boolean;
  message?: string;
  error?: string;
}

/**
 * Determines whether an authenticated Firebase user must verify their email
 * before entering a private Kutumba Finance cloud workspace.
 *
 * - Google Sign-In accounts (`google.com` provider) are already verified and never blocked.
 * - Email/Password accounts require `emailVerified === true`.
 */
export function requiresEmailVerification(user: AuthUserLike | null | undefined): boolean {
  if (!user) return false;
  if (user.emailVerified) return false;
  const providerIds = (user.providerData || [])
    .map((p) => p?.providerId)
    .filter((id): id is string => Boolean(id));
  if (providerIds.includes('google.com')) {
    return false;
  }
  return true;
}

export async function registerWithEmailVerification<TUser extends AuthUserLike>(
  deps: Pick<
    EmailAuthFlowDeps<TUser>,
    'createUser' | 'updateDisplayName' | 'sendVerification' | 'mapError'
  >,
  params: {
    fullName: string;
    email: string;
    password: string;
    continueUrl?: string;
  }
): Promise<EmailRegistrationResult<TUser>> {
  const cleanName = params.fullName.trim();
  const cleanEmail = params.email.trim();
  const rawPassword = params.password;

  if (!cleanName) {
    return {
      success: false,
      verificationRequired: false,
      error: 'Please enter your full name.',
    };
  }
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return {
      success: false,
      verificationRequired: false,
      error: 'Please enter a valid email address.',
    };
  }
  if (!rawPassword || rawPassword.length < 6) {
    return {
      success: false,
      verificationRequired: false,
      error: 'Password must be at least 6 characters.',
    };
  }

  try {
    const cred = await deps.createUser(cleanEmail, rawPassword);
    await deps.updateDisplayName(cred.user, cleanName.slice(0, 80)).catch(() => {});

    try {
      await deps.sendVerification(cred.user, params.continueUrl);
    } catch (verifyErr) {
      return {
        success: false,
        verificationRequired: true,
        user: cred.user,
        message: EMAIL_VERIFICATION_REQUIRED_MESSAGE,
        error: `${EMAIL_VERIFICATION_REQUIRED_MESSAGE} (${deps.mapError(verifyErr)})`,
      };
    }

    return {
      success: false,
      verificationRequired: true,
      user: cred.user,
      message: EMAIL_VERIFICATION_REQUIRED_MESSAGE,
    };
  } catch (err) {
    return {
      success: false,
      verificationRequired: false,
      error: deps.mapError(err),
    };
  }
}

export async function signInWithEmailVerificationCheck<TUser extends AuthUserLike>(
  deps: Pick<EmailAuthFlowDeps<TUser>, 'signIn' | 'mapError'>,
  params: {
    email: string;
    password: string;
  }
): Promise<EmailSignInResult<TUser>> {
  const cleanEmail = params.email.trim();
  if (!cleanEmail || !params.password) {
    return {
      success: false,
      verificationRequired: false,
      error: 'Please enter your email address and password.',
    };
  }

  try {
    const cred = await deps.signIn(cleanEmail, params.password);
    // Refresh token/claims in case the user verified their email before signing back in
    await cred.user.reload().catch(() => {});

    if (requiresEmailVerification(cred.user)) {
      return {
        success: false,
        verificationRequired: true,
        user: cred.user,
        error: EMAIL_VERIFICATION_REQUIRED_MESSAGE,
      };
    }

    return {
      success: true,
      verificationRequired: false,
      user: cred.user,
    };
  } catch (err) {
    return {
      success: false,
      verificationRequired: false,
      error: deps.mapError(err),
    };
  }
}

export async function resendVerificationEmailForUser<TUser extends AuthUserLike>(
  deps: Pick<EmailAuthFlowDeps<TUser>, 'sendVerification' | 'mapError'>,
  user: TUser | null | undefined,
  continueUrl?: string
): Promise<VerificationResendResult> {
  if (!user) {
    return {
      success: false,
      error: 'Sign in with your registered email and password first to resend the verification email.',
    };
  }

  try {
    await user.reload().catch(() => {});
    if (!requiresEmailVerification(user)) {
      return {
        success: true,
        alreadyVerified: true,
        message: 'Your email is already verified. Opening your workspace...',
      };
    }
    await deps.sendVerification(user, continueUrl);
    return {
      success: true,
      alreadyVerified: false,
      message: `Verification email sent to ${user.email || 'your email address'}. Please check your inbox and spam folder.`,
    };
  } catch (err) {
    return {
      success: false,
      error: deps.mapError(err),
    };
  }
}

export async function sendCloudPasswordReset<TUser extends AuthUserLike>(
  deps: Pick<EmailAuthFlowDeps<TUser>, 'sendResetEmail' | 'mapError'>,
  email: string,
  continueUrl?: string
): Promise<PasswordResetResult> {
  const cleanEmail = email.trim();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return {
      success: false,
      error: 'Please enter a valid registered email address.',
    };
  }

  try {
    await deps.sendResetEmail(cleanEmail, continueUrl);
    return {
      success: true,
      message: `Password reset email sent to ${cleanEmail}. Check your inbox and spam folder to reset your password.`,
    };
  } catch (err) {
    return {
      success: false,
      error: deps.mapError(err),
    };
  }
}
