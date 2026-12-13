import { HttpException, HttpStatus, Injectable } from '@nestjs/common';

/**
 * Rate limit simple en memoria para el endpoint público de reserva.
 * Alcance MVP single-instancia: si la API se escala horizontalmente,
 * este límite debe moverse a Redis (Fase 7). Ver Fase 3 §7.
 */
@Injectable()
export class PublicRateLimiter {
  private readonly hits = new Map<string, number[]>();

  check(key: string, now: number = Date.now(), limit = 5, windowMs = 10 * 60_000): void {
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < windowMs);
    if (recent.length >= limit) {
      this.hits.set(key, recent);
      throw new HttpException('Demasiadas solicitudes. Intentá de nuevo en unos minutos.', HttpStatus.TOO_MANY_REQUESTS);
    }
    recent.push(now);
    this.hits.set(key, recent);
  }
}
