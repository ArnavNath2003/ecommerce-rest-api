/* eslint-disable no-console -- the only module that writes to the console */

/** Start-up, shutdown and unexpected-error messages. Request lines come from morgan. */
export const logger = {
  info(message) {
    console.log(message);
  },

  warn(message) {
    console.warn(message);
  },

  error(message, error) {
    if (error === undefined) {
      console.error(message);
    } else {
      console.error(message, error);
    }
  },
};
