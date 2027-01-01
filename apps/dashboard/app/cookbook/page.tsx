import type { Metadata } from "next";
import { Cookbook } from "./cookbook";

export const metadata: Metadata = { title: "Developer cookbook" };
export default function CookbookPage() { return <Cookbook />; }
