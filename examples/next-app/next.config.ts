import { createTrelon } from "@trelon/plugin/next";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactCompiler: true,
};

const withTrelon = createTrelon();

export default withTrelon(nextConfig);
