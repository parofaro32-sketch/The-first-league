import NextAuth from "next-auth";
import DiscordProvider from "next-auth/providers/discord";

const Discord = DiscordProvider({
  clientId: process.env.DISCORD_CLIENT_ID,
  clientSecret: process.env.DISCORD_CLIENT_SECRET,
  // The callback URL must match the one in Discord portal:
  // http://localhost:3000/api/auth/callback/discord
});

export const GET = NextAuth({
  providers: [Discord],
}).handler;
export const POST = NextAuth({
  providers: [Discord],
}).handler;
