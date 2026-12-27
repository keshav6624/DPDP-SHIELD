export default {
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
        ],
      },
      {
        source: "/scanner.worker.js",
        headers: [
          {
            key: "Content-Security-Policy",
            value: "default-src 'none'; connect-src 'none'; script-src 'self'",
          },
        ],
      },
    ];
  },
};
