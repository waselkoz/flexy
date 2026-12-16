// Icône de l'app installée sur le téléphone (PNG généré, pas de fichier binaire à maintenir).
import { ImageResponse } from 'next/og';

export async function GET(_, { params }) {
  const n = Number((await params).size);
  const s = [180, 192, 512].includes(n) ? n : 192;
  return new ImageResponse(
    <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#16133F', color: '#fff', fontSize: s * 0.6, fontWeight: 700 }}>
      f
      <div style={{ width: s * 0.1, height: s * 0.1, borderRadius: '50%', background: '#FFC83D', marginTop: s * 0.28, marginLeft: s * 0.02 }} />
    </div>,
    { width: s, height: s },
  );
}
