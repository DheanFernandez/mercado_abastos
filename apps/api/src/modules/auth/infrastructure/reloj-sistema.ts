import { Injectable } from '@nestjs/common';
import type { Reloj } from '../application/ports/reloj.js';

@Injectable()
export class RelojSistema implements Reloj {
  ahora(): Date {
    return new Date();
  }
}
