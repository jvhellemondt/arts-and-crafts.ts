import z from "zod";

export const email = z.string().trim().toLowerCase().pipe(z.email()).brand<"Email">();

export type Email = {
  parsed: z.infer<typeof email>;
  input: z.input<typeof email>;
};
