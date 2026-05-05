import React, { useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Alert,
} from "react-native";
import { useSignIn, useSignUp, useClerk } from "@clerk/expo";
import { Ionicons } from "@expo/vector-icons";

type Screen = "sign-in" | "sign-up" | "verify-email" | "forgot-password" | "reset-verify";

const NAVY = "#1F457A";
const NAVY_LIGHT = "#2B5FA8";
const BG = "#F5F8FC";
const BORDER = "#D8E3EF";
const TEXT = "#1A2540";
const MUTED = "#687A8F";
const DANGER = "#DC2626";

export function ClerkAuthFlow() {
  const [screen, setScreen] = useState<Screen>("sign-in");

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.logoRow}>
          <View style={styles.logoBox}>
            <Ionicons name="shield-checkmark" size={28} color="white" />
          </View>
          <Text style={styles.appName}>MortgageShield CRM</Text>
        </View>

        {screen === "sign-in" && (
          <SignInForm
            onForgotPassword={() => setScreen("forgot-password")}
            onSignUp={() => setScreen("sign-up")}
          />
        )}
        {screen === "sign-up" && (
          <SignUpForm
            onSignIn={() => setScreen("sign-in")}
            onVerify={() => setScreen("verify-email")}
          />
        )}
        {screen === "verify-email" && (
          <VerifyEmailForm onBack={() => setScreen("sign-up")} />
        )}
        {screen === "forgot-password" && (
          <ForgotPasswordForm
            onBack={() => setScreen("sign-in")}
            onCodeSent={() => setScreen("reset-verify")}
          />
        )}
        {screen === "reset-verify" && (
          <ResetPasswordForm onBack={() => setScreen("sign-in")} />
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function SignInForm({
  onForgotPassword,
  onSignUp,
}: {
  onForgotPassword: () => void;
  onSignUp: () => void;
}) {
  const { signIn, errors, fetchStatus } = useSignIn();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const loading = fetchStatus === "fetching";

  const handleSubmit = async () => {
    if (!email || !password) return;
    const { error } = await signIn.password({ emailAddress: email, password });
    if (error) return;
    if (signIn.status === "complete") {
      await signIn.finalize({
        navigate: ({ decorateUrl }) => {
          const url = decorateUrl("/");
          if (!url.startsWith("http")) return;
        },
      });
    }
  };

  return (
    <View style={styles.card}>
      <Text style={styles.title}>Welcome back</Text>
      <Text style={styles.subtitle}>Sign in to your account</Text>

      <Text style={styles.label}>Email address</Text>
      <TextInput
        style={styles.input}
        value={email}
        onChangeText={setEmail}
        placeholder="name.pinnacle@gmail.com"
        placeholderTextColor={MUTED}
        autoCapitalize="none"
        keyboardType="email-address"
        autoComplete="email"
      />
      {errors?.fields?.identifier && (
        <Text style={styles.error}>{errors.fields.identifier.message}</Text>
      )}

      <Text style={styles.label}>Password</Text>
      <View style={styles.pwRow}>
        <TextInput
          style={[styles.input, { flex: 1, marginBottom: 0 }]}
          value={password}
          onChangeText={setPassword}
          placeholder="Your password"
          placeholderTextColor={MUTED}
          secureTextEntry={!showPw}
          autoComplete="current-password"
        />
        <TouchableOpacity style={styles.eyeBtn} onPress={() => setShowPw(v => !v)}>
          <Ionicons name={showPw ? "eye-off-outline" : "eye-outline"} size={18} color={MUTED} />
        </TouchableOpacity>
      </View>
      {errors?.fields?.password && (
        <Text style={styles.error}>{errors.fields.password.message}</Text>
      )}

      <TouchableOpacity onPress={onForgotPassword} style={styles.forgotBtn}>
        <Text style={styles.forgotText}>Forgot password?</Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={[styles.primaryBtn, loading && styles.btnDisabled]}
        onPress={handleSubmit}
        disabled={loading || !email || !password}
      >
        {loading ? (
          <ActivityIndicator color="white" />
        ) : (
          <Text style={styles.primaryBtnText}>Sign In</Text>
        )}
      </TouchableOpacity>

      <View style={styles.switchRow}>
        <Text style={styles.switchText}>Don't have an account? </Text>
        <TouchableOpacity onPress={onSignUp}>
          <Text style={styles.linkText}>Create account</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

function SignUpForm({
  onSignIn,
  onVerify,
}: {
  onSignIn: () => void;
  onVerify: () => void;
}) {
  const { signUp, errors, fetchStatus } = useSignUp();
  const [email, setEmail] = useState(".pinnacle@gmail.com");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const loading = fetchStatus === "fetching";

  const handleSubmit = async () => {
    if (!email || !password) return;
    const { error } = await signUp.password({ emailAddress: email, password });
    if (error) return;
    await signUp.verifications.sendEmailCode();
    onVerify();
  };

  return (
    <View style={styles.card}>
      <Text style={styles.title}>Create account</Text>
      <Text style={styles.subtitle}>Use your name.pinnacle@gmail.com email</Text>

      <Text style={styles.label}>Email address</Text>
      <TextInput
        style={styles.input}
        value={email}
        onChangeText={setEmail}
        placeholder="name.pinnacle@gmail.com"
        placeholderTextColor={MUTED}
        autoCapitalize="none"
        keyboardType="email-address"
        autoComplete="email"
      />
      {errors?.fields?.emailAddress && (
        <Text style={styles.error}>{errors.fields.emailAddress.message}</Text>
      )}

      <Text style={styles.label}>Password</Text>
      <View style={styles.pwRow}>
        <TextInput
          style={[styles.input, { flex: 1, marginBottom: 0 }]}
          value={password}
          onChangeText={setPassword}
          placeholder="Create a strong password"
          placeholderTextColor={MUTED}
          secureTextEntry={!showPw}
          autoComplete="new-password"
        />
        <TouchableOpacity style={styles.eyeBtn} onPress={() => setShowPw(v => !v)}>
          <Ionicons name={showPw ? "eye-off-outline" : "eye-outline"} size={18} color={MUTED} />
        </TouchableOpacity>
      </View>
      {errors?.fields?.password && (
        <Text style={styles.error}>{errors.fields.password.message}</Text>
      )}

      <TouchableOpacity
        style={[styles.primaryBtn, loading && styles.btnDisabled]}
        onPress={handleSubmit}
        disabled={loading || !email || !password}
      >
        {loading ? (
          <ActivityIndicator color="white" />
        ) : (
          <Text style={styles.primaryBtnText}>Create Account</Text>
        )}
      </TouchableOpacity>

      <View style={styles.switchRow}>
        <Text style={styles.switchText}>Already have an account? </Text>
        <TouchableOpacity onPress={onSignIn}>
          <Text style={styles.linkText}>Sign in</Text>
        </TouchableOpacity>
      </View>

      <View nativeID="clerk-captcha" />
    </View>
  );
}

function VerifyEmailForm({ onBack }: { onBack: () => void }) {
  const { signUp, errors, fetchStatus } = useSignUp();
  const [code, setCode] = useState("");
  const loading = fetchStatus === "fetching";

  const handleVerify = async () => {
    await signUp.verifications.verifyEmailCode({ code });
    if (signUp.status === "complete") {
      await signUp.finalize({
        navigate: ({ decorateUrl }) => {
          const url = decorateUrl("/");
          if (!url.startsWith("http")) return;
        },
      });
    }
  };

  return (
    <View style={styles.card}>
      <Text style={styles.title}>Verify your email</Text>
      <Text style={styles.subtitle}>
        We sent a 6-digit code to your email address
      </Text>

      <Text style={styles.label}>Verification code</Text>
      <TextInput
        style={styles.input}
        value={code}
        onChangeText={setCode}
        placeholder="Enter 6-digit code"
        placeholderTextColor={MUTED}
        keyboardType="number-pad"
        maxLength={6}
      />
      {errors?.fields?.code && (
        <Text style={styles.error}>{errors.fields.code.message}</Text>
      )}

      <TouchableOpacity
        style={[styles.primaryBtn, loading && styles.btnDisabled]}
        onPress={handleVerify}
        disabled={loading || code.length < 6}
      >
        {loading ? <ActivityIndicator color="white" /> : <Text style={styles.primaryBtnText}>Verify Email</Text>}
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.secondaryBtn}
        onPress={() => signUp.verifications.sendEmailCode()}
      >
        <Text style={styles.secondaryBtnText}>Resend code</Text>
      </TouchableOpacity>

      <TouchableOpacity onPress={onBack} style={styles.backRow}>
        <Ionicons name="arrow-back" size={14} color={MUTED} />
        <Text style={styles.backText}>Go back</Text>
      </TouchableOpacity>
    </View>
  );
}

function ForgotPasswordForm({
  onBack,
  onCodeSent,
}: {
  onBack: () => void;
  onCodeSent: () => void;
}) {
  const { client } = useClerk();
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSend = async () => {
    if (!email) return;
    setLoading(true);
    try {
      await client.signIn.create({
        strategy: "reset_password_email_code",
        identifier: email,
      });
      onCodeSent();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to send reset email.";
      Alert.alert("Error", msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.card}>
      <Text style={styles.title}>Reset password</Text>
      <Text style={styles.subtitle}>
        Enter your email and we'll send you a reset code
      </Text>

      <Text style={styles.label}>Email address</Text>
      <TextInput
        style={styles.input}
        value={email}
        onChangeText={setEmail}
        placeholder="name.pinnacle@gmail.com"
        placeholderTextColor={MUTED}
        autoCapitalize="none"
        keyboardType="email-address"
      />

      <TouchableOpacity
        style={[styles.primaryBtn, loading && styles.btnDisabled]}
        onPress={handleSend}
        disabled={loading || !email}
      >
        {loading ? <ActivityIndicator color="white" /> : <Text style={styles.primaryBtnText}>Send Reset Email</Text>}
      </TouchableOpacity>

      <TouchableOpacity onPress={onBack} style={styles.backRow}>
        <Ionicons name="arrow-back" size={14} color={MUTED} />
        <Text style={styles.backText}>Back to sign in</Text>
      </TouchableOpacity>
    </View>
  );
}

function ResetPasswordForm({ onBack }: { onBack: () => void }) {
  const clerk = useClerk();
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleReset = async () => {
    if (!code || !password) return;
    setLoading(true);
    try {
      const result = await clerk.client!.signIn.attemptFirstFactor({
        strategy: "reset_password_email_code",
        code,
        password,
      } as Parameters<typeof clerk.client.signIn.attemptFirstFactor>[0]);
      if (result.status === "complete") {
        await clerk.setActive({ session: result.createdSessionId });
      } else {
        Alert.alert("Error", "Password reset incomplete. Please try again.");
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to reset password.";
      Alert.alert("Error", msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.card}>
      <Text style={styles.title}>Set new password</Text>
      <Text style={styles.subtitle}>
        Enter the code from your email and choose a new password
      </Text>

      <Text style={styles.label}>Reset code</Text>
      <TextInput
        style={styles.input}
        value={code}
        onChangeText={setCode}
        placeholder="Enter reset code"
        placeholderTextColor={MUTED}
        keyboardType="number-pad"
      />

      <Text style={styles.label}>New password</Text>
      <View style={styles.pwRow}>
        <TextInput
          style={[styles.input, { flex: 1, marginBottom: 0 }]}
          value={password}
          onChangeText={setPassword}
          placeholder="New password"
          placeholderTextColor={MUTED}
          secureTextEntry={!showPw}
        />
        <TouchableOpacity style={styles.eyeBtn} onPress={() => setShowPw(v => !v)}>
          <Ionicons name={showPw ? "eye-off-outline" : "eye-outline"} size={18} color={MUTED} />
        </TouchableOpacity>
      </View>

      <TouchableOpacity
        style={[styles.primaryBtn, loading && styles.btnDisabled]}
        onPress={handleReset}
        disabled={loading || !code || !password}
      >
        {loading ? <ActivityIndicator color="white" /> : <Text style={styles.primaryBtnText}>Reset Password</Text>}
      </TouchableOpacity>

      <TouchableOpacity onPress={onBack} style={styles.backRow}>
        <Ionicons name="arrow-back" size={14} color={MUTED} />
        <Text style={styles.backText}>Back to sign in</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: BG,
  },
  scroll: {
    flexGrow: 1,
    justifyContent: "center",
    padding: 24,
  },
  logoRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    justifyContent: "center",
    marginBottom: 28,
  },
  logoBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: NAVY,
    alignItems: "center",
    justifyContent: "center",
  },
  appName: {
    fontSize: 18,
    fontFamily: "Inter_700Bold",
    color: NAVY,
  },
  card: {
    backgroundColor: "white",
    borderRadius: 16,
    padding: 24,
    borderWidth: 1,
    borderColor: BORDER,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 3,
  },
  title: {
    fontSize: 22,
    fontFamily: "Inter_700Bold",
    color: TEXT,
    marginBottom: 4,
  },
  subtitle: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: MUTED,
    marginBottom: 20,
  },
  label: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    color: TEXT,
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    color: TEXT,
    backgroundColor: "white",
    marginBottom: 14,
  },
  pwRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 14,
  },
  eyeBtn: {
    padding: 10,
  },
  forgotBtn: {
    alignSelf: "flex-end",
    marginBottom: 20,
    marginTop: -8,
  },
  forgotText: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    color: NAVY,
  },
  primaryBtn: {
    backgroundColor: NAVY,
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: "center",
    marginBottom: 16,
  },
  btnDisabled: {
    opacity: 0.5,
  },
  primaryBtnText: {
    color: "white",
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  secondaryBtn: {
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: "center",
    marginBottom: 16,
  },
  secondaryBtnText: {
    color: TEXT,
    fontSize: 14,
    fontFamily: "Inter_500Medium",
  },
  switchRow: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
  },
  switchText: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: MUTED,
  },
  linkText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    color: NAVY,
  },
  backRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    justifyContent: "center",
    marginTop: 8,
  },
  backText: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: MUTED,
  },
  error: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    color: DANGER,
    marginTop: -8,
    marginBottom: 10,
  },
});
