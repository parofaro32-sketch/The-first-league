import { NextResponse } from "next/server";

export async function POST() {
  return NextResponse.json(
    { error: "Username/password login has been removed. Please sign in with your email address." },
    { status: 410 }
  );
}
