const COLORS = {
  reset: '\x1b[0m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m',
  gray: '\x1b[90m',
};

const colorize = (color, text) => `${COLORS[color]}${text}${COLORS.reset}`;

module.exports = {
  info: (msg) => console.log(colorize('cyan', '[info]'), msg),
  success: (msg) => console.log(colorize('green', '[ok]  '), msg),
  warn: (msg) => console.log(colorize('yellow', '[warn]'), msg),
  error: (msg) => console.error(colorize('red', '[fail]'), msg),
  dim: (msg) => console.log(colorize('gray', msg)),
  colorize,
};
