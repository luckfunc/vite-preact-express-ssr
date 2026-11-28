export const root = process.cwd();
export const isProduction = process.env.NODE_ENV === 'production';
export const port = Number(process.env.PORT ?? 5173);
