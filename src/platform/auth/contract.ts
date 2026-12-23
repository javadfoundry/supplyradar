import { z } from "zod";

export const MIN_PASSWORD = 10;
export const MAX_PASSWORD = 128;

const email = z.string().trim().toLowerCase().pipe(z.email().max(254));

export const signInInput = z.object({ email, password: z.string().min(1).max(MAX_PASSWORD) });
export const signUpInput = z.object({
  name: z.string().trim().min(2).max(80),
  email,
  password: z.string().min(MIN_PASSWORD).max(MAX_PASSWORD),
});

export type SignInInput = z.infer<typeof signInInput>;
export type SignUpInput = z.infer<typeof signUpInput>;
