"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/auth-provider";
import LoginScreen from "@/components/login-screen";

export default function LoginPage() {
  const router = useRouter();
  const { token, user } = useAuth();

  useEffect(() => {
    if (token && user) {
      router.replace("/");
    }
  }, [token, user, router]);

  return <LoginScreen onSuccess={() => router.replace("/")} />;
}
