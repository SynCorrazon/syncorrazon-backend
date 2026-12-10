import type { NextFunction, Request, Response } from 'express';
import type { ObjectSchema } from 'joi';

import { BadRequestError } from '../errors/custom-errors.js';

type RequestProperty = 'body' | 'params' | 'query';

type ValidationSchemas = Partial<Record<RequestProperty, ObjectSchema>>;

export function validate(schemas: ValidationSchemas) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      for (const property of Object.keys(schemas) as RequestProperty[]) {
        const schema = schemas[property];

        if (!schema) continue;

        const { error, value } = schema.validate(req[property], {
          abortEarly: false,
          stripUnknown: true,
        });

        if (error) {
          const message = error.details.map((detail) => detail.message).join(', ');

          throw new BadRequestError(message);
        }

        // Express 5 exposes req.query as a getter-only property, so assigning throws.
        // Redefine it on the request instance so downstream handlers see the validated value.
        Object.defineProperty(req, property, {
          value,
          writable: true,
          configurable: true,
          enumerable: true,
        });
      }

      next();
    } catch (error) {
      next(error);
    }
  };
}
