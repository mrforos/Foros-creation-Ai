interface ForosLogoProps {
  size?: number;
  className?: string;
}

/**
 * Recreates the Foros Creation AI navy rounded-square brain/circuit emblem
 * from the user's blueprint screenshot as a crisp vector mark.
 */
export function ForosLogo({ size = 56, className = '' }: ForosLogoProps) {
  return (
    <div
      className={`inline-flex shrink-0 items-center justify-center rounded-[24%] bg-[#1f447e] text-white ${className}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg
        width={Math.round(size * 0.62)}
        height={Math.round(size * 0.62)}
        viewBox="0 0 48 48"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        {/* Left organic brain lobe */}
        <path
          d="M23.5 11.5C20 11.5 17.5 13.8 17.5 16.8C14.7 17.2 12.8 19.6 12.8 22.4C12.8 24.4 13.8 26.2 15.3 27.3C14.5 28.4 14.1 29.8 14.1 31.3C14.1 34.7 16.8 37.3 20.3 37.3C21.6 37.3 22.7 36.9 23.5 36.2V11.5Z"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M17.8 21.8C19.6 21.8 20.8 23.1 20.8 24.8C20.8 26.6 19.4 27.9 17.7 28"
          stroke="currentColor"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
        <path
          d="M19.2 31.8H23.2"
          stroke="currentColor"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
        {/* Right neural circuit branches */}
        <path
          d="M23.5 16.2H31.5C32.9 16.2 34 15.1 34 13.7"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <circle cx="34" cy="12" r="2.2" fill="currentColor" />
        <path
          d="M23.5 24H33.5"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <circle cx="35.6" cy="24" r="2.2" fill="currentColor" />
        <path
          d="M23.5 31.8H30.8C32.2 31.8 33.3 32.9 33.3 34.3"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <circle cx="33.3" cy="36" r="2.2" fill="currentColor" />
      </svg>
    </div>
  );
}
