// SVGO config for the project's illustrations and the architecture diagram.
// The default preset removes the ids that aria-labelledby points to, plus <title>,
// <desc> and viewBox. Those four plugins stay off so the SVGs stay accessible and responsive.
// Usage: npx svgo@4.1.0 --config docs/design/svgo.config.mjs <file.svg>
export default {
  multipass: true,
  plugins: [
    {
      name: 'preset-default',
      params: {
        overrides: {
          removeTitle: false,
          removeDesc: false,
          cleanupIds: false,
          removeViewBox: false,
        },
      },
    },
  ],
};
