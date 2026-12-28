import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

const nextConfig: NextConfig = {
  // 開発ルールはリポジトリで管理し、起動時のAGENTS.mdへの追記を防ぐ。
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default function config(phase: string): NextConfig {
  // 公開前は環境不明のビルドも閉じる。旧API・Server Actions・Proxyを配信しない。
  const preview = process.env.VERCEL_ENV === "preview";
  if (phase === PHASE_DEVELOPMENT_SERVER || preview) return nextConfig;
  return { ...nextConfig, pageExtensions: ["holding.ts"] };
}
