import { RuntimeError } from '@serenity-js/core/errors';

/**
 * @private
 */
export class UnableToRetrieveFeatureFileMap extends RuntimeError {
    constructor(message: string, cause?: unknown) {
        super(UnableToRetrieveFeatureFileMap, message, cause);
    }
}
