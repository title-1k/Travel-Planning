import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Application boundary caught error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F9F6F2] flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-white border border-[#E3DCD4] rounded-3xl p-8 shadow-sm">
            <h1 className="text-lg font-bold text-[#1A1D46]">
              เกิดข้อผิดพลาด
            </h1>
            <p className="mt-2 text-[13px] text-[#3B3B5E] leading-relaxed">
              ระบบพบข้อผิดพลาดขณะซิงก์ข้อมูลทริปของคุณ
            </p>
            <div className="mt-4 p-3 bg-[#F9F6F2] border border-[#DDD5CC] rounded-xl font-mono text-xs text-[#3B3B5E] break-words max-h-40 overflow-auto">
              {this.state.message}
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-6 h-[40px] px-5 text-[13px] font-semibold text-white bg-[#1A1D46] hover:bg-[#2B2E59] rounded-xl transition-colors cursor-pointer"
            >
              โหลดหน้าใหม่
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
