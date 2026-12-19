import NextAuth from "next-auth";
import DiscordProvider from "next-auth/providers/discord";

const clientId = process.env.DISCORD_CLIENT_ID;
const clientSecret = process.env.DISCORD_CLIENT_SECRET;

// Build providers array conditionally
const providers = clientId && clientSecret
  ? [DiscordProvider({ clientId, clientSecret })]
  : [];

export const GET = NextAuth({ providers }).handler;
export const POST = NextAuth({ providers }).handler;
