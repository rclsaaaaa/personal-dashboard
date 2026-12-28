import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 開発ルールはリポジトリで管理し、起動時のAGENTS.mdへの追記を防ぐ。
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
