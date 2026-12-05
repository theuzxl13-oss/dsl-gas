export class AppError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    Object.assign(this, extra);
  }
}
export const badRequest = (m, extra) => new AppError(400, m, extra);
export const unauthorized = (m = 'Não autenticado') => new AppError(401, m);
export const forbidden = (m = 'Você não tem permissão para esta operação') => new AppError(403, m);
export const notFound = (m = 'Registro não encontrado') => new AppError(404, m);
export const conflict = (m, extra) => new AppError(409, m, extra);
