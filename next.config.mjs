/** @type {import('next').NextConfig} */
export default {
  // Ouvrir le serveur de dev depuis un téléphone sur le même Wi-Fi.
  allowedDevOrigins: ['192.168.*.*', '10.*.*.*', '172.16.*.*', '26.*.*.*'],
  devIndicators: false, // pas de badge Next.js pendant les démos
};
