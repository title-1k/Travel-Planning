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

interface TabErrorBoundaryProps {
  children: React.ReactNode;
  resetKey?: string;
}

export class TabErrorBoundary extends React.Component<
  TabErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: TabErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'ไม่สามารถโหลดหน้านี้ได้',
    };
  }

  componentDidUpdate(prevProps: TabErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, message: '' });
    }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Tab boundary caught error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="rounded-2xl bg-white border border-[#E3DCD4] px-5 py-10 text-center space-y-3">
          <h2 className="text-sm sm:text-base font-bold text-[#1A1D46]">
            โหลดหน้านี้ไม่สำเร็จ
          </h2>
          <p className="text-xs text-[#6E6C80] max-w-sm mx-auto break-words">
            {this.state.message || 'กรุณาลองอีกครั้งหรือสลับแท็บแล้วกลับมาใหม่'}
          </p>
          <div className="flex items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="h-[38px] px-4 rounded-xl bg-[#EDE7DF] hover:bg-[#E3DCD4] text-[#3B3B5E] text-xs font-semibold transition-colors cursor-pointer"
            >
              ลองอีกครั้ง
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="h-[38px] px-4 rounded-xl bg-[#1A1D46] hover:bg-[#2B2E59] text-white text-xs font-semibold transition-colors cursor-pointer"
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
