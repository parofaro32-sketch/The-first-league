import NextAuth from "next-auth";
import DiscordProvider from "next-auth/providers/discord";

const Discord = DiscordProvider({
  clientId: process.env.DISCORD_CLIENT_ID as string,
  clientSecret: process.env.DISCORD_CLIENT_SECRET as string,
  // Callback URL must match the one in Discord portal:
  // http://localhost:3000/api/auth/callback/discord
});

const authOptions = {
  providers: [Discord],
};

export const GET = NextAuth(authOptions).handler;
export const POST = NextAuth(authOptions).handler;
