export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return Response.json({ error: 'source_not_indexed', id, message: 'Official Wiki ingestion has not been run. DEMO_MODE cannot create an official source.' }, { status: 404 });
}
