export async function GET() {
  return Response.json({ mode: 'demo', source: 'https://wiki.qidi3d.com', documents: 0, sections: 0, chunks: 0, indexed: 0, failed: 0, lastSync: null, printerCoverage: ['Q2'], officialClaimsEnabled: false });
}
