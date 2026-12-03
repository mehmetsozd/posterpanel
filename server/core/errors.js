export class AppError extends Error {
  constructor(message, status = 400, details = null) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.details = details;
  }
}

// Express 5 forwards rejected promises to the error middleware on its own, so
// handlers can simply be async.
export function errorMiddleware(error, _req, res, _next) {
  if (error instanceof AppError) {
    return res.status(error.status).json({ message: error.message, details: error.details });
  }
  if (error?.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({ message: "Dosya çok büyük." });
  }
  console.error(error);
  res.status(500).json({ message: error?.message || "Beklenmeyen sunucu hatası." });
}
