/** Result of an outbound HTTP call to the owner-configured DCC server. */
export type DccCallbackResult = {
  path: string;
  outcome: 'skipped' | 'success' | 'http_error' | 'network_error';
  message: string;
  httpStatus?: number;
  /** Truncated response text from DCC (success or error body). */
  responseBody?: string;
  /** True when the call was routed through the company's VPN proxy. */
  viaVpn?: boolean;
  /**
   * Value of the `x-proxy-error` response header: the VPN proxy itself stopped the call,
   * so the failure is on the VPN side and the client's server never answered.
   */
  proxyError?: string;
};
