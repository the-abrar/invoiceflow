import Link from "next/link";

export default function NotFound() {
  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
      <div className="bg-white p-8 rounded-lg shadow-sm border border-gray-100 max-w-md w-full text-center">
        <h2 className="text-lg font-bold text-gray-800 mb-2">Page not found</h2>
        <p className="text-gray-500 text-sm mb-6">
          The page you&rsquo;re looking for doesn&rsquo;t exist.
        </p>
        <div className="space-y-3">
          <Link
            href="/"
            className="inline-flex items-center text-sm text-blue-600 hover:underline"
          >
            <span className="mr-2">←</span> Back to home
          </Link>
          <Link
            href="/login"
            className="inline-flex items-center text-sm text-blue-600 hover:underline"
          >
            <span className="mr-2">→</span> Log in
          </Link>
        </div>
      </div>
    </div>
  );
}
