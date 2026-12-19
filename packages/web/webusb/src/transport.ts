// The transport seam: the half of @gjsify/webusb that touches hardware.
//
// The WebUSB layer above this seam knows nothing about ioctls. It knows that
// a device can be opened, claimed, transferred on and closed, and that a
// transfer answers with bytes and a status. Everything else — how the bytes
// travel, whether the device is a real one or a fixture — is behind the
// interface.
//
// WHY A SEAM AT ALL. Two reasons, and the second is the one that matters:
//
//  1. The Linux backend is a C library behind a GI typelib. Loading it means
//     a dynamic import that only resolves where the typelib is installed.
//     A browser has `navigator.usb` instead, and a test has a fixture.
//     The seam is where those three meet.
//
//  2. The seam is what lets the hardware-free tests exist at all. A test
//     cannot ask for a real device, so it supplies a fixture — and the
//     fixture is the same interface the real backend implements, so the test
//     exercises the code that runs on hardware, not a copy of it.

/** The status byte a transfer ends with. */
export type TransferStatus = 'ok' | 'stall' | 'babble';

/** The result of a transfer that reads from the device. */
export interface TransportInResult {
    /** The bytes the device sent. */
    readonly data: DataView;
    /** The status byte of the transfer. */
    readonly status: TransferStatus;
}

/** The result of a transfer that writes to the device. */
export interface TransportOutResult {
    /** How many bytes the device accepted. */
    readonly bytesWritten: number;
    /** The status byte of the transfer. */
    readonly status: TransferStatus;
}

/** The parameters of a control transfer. */
export interface TransportControlParameters {
    /** The `bmRequestType` byte. */
    requestType: number;
    /** The `bRequest` byte. */
    request: number;
    /** The `wValue` field. */
    value: number;
    /** The `wIndex` field. */
    index: number;
    /** The `wLength` field. */
    length: number;
    /** The deadline in milliseconds; 0 means "no deadline". */
    timeout: number;
}

/** The parameters of a control transfer that WRITES to the device. */
export interface TransportControlOutParameters extends TransportControlParameters {
    /** The bytes to send. */
    readonly data: DataView;
}

/**
 * The parameters of a control transfer that is submitted and then abandoned.
 *
 * The LENGTH of the data stage is the setup packet's `wLength`, and the
 * bytes the caller has are padded to that length with `fill`.
 */
export interface TransportControlSubmitParameters extends TransportControlParameters {
    /** The bytes to send; the rest of the stage is padded with `fill`. */
    readonly data: DataView;
    /** The byte the rest of the data stage is padded with; 0 means "no padding". */
    readonly fill: number;
    /** How long to wait between the submission and the discard, in milliseconds. */
    readonly wait: number;
    /** How long to wait for the discarded URB to come back, in milliseconds. */
    readonly deadline: number;
}

/** A transfer that goes out to the device. */
export interface TransportOutgoingTransfer {
    kind: 'out';
    /** The endpoint's number. */
    endpoint: number;
    /** The bytes to send. */
    data: DataView;
    /** The deadline in milliseconds; 0 means "no deadline". */
    timeout: number;
}

/** A transfer that comes back from the device. */
export interface TransportIncomingTransfer {
    kind: 'in';
    /** The endpoint's number. */
    endpoint: number;
    /** How many bytes to read. */
    length: number;
    /** The deadline in milliseconds; 0 means "no deadline". */
    timeout: number;
}

/** A transfer on a non-control endpoint. */
export type TransportTransfer = TransportOutgoingTransfer | TransportIncomingTransfer;

/**
 * The transport: everything @gjsify/webusb needs from a USB device.
 *
 * An implementation owns the file descriptor; the WebUSB layer never sees
 * one. That is what keeps the spec's API (which has no notion of a
 * descriptor) honest.
 */
export interface UsbTransport {
    /** Opens the device. */
    open(): void;
    /** Closes the device. */
    close(): void;
    /** Claims an interface for this process. */
    claimInterface(interfaceNumber: number): void;
    /** Releases a claimed interface. */
    releaseInterface(interfaceNumber: number): void;
    /** Runs a control transfer that reads from the device. */
    controlTransferIn(parameters: TransportControlParameters): TransportInResult;
    /** Runs a control transfer that writes to the device. */
    controlTransferOut(parameters: TransportControlOutParameters): TransportOutResult;
    /**
     * Runs a control transfer that is submitted and then ABANDONED, so the
     * caller learns how many bytes the device WOULD have sent.
     *
     * NOT part of the spec's transport — it belongs to the nonstandard
     * `controlTransferInAbort`, and a transport that cannot do it simply
     * does not have this method.
     */
    controlTransferInAbort?(parameters: TransportControlParameters): {
        readonly status: number;
        readonly actualLength: number;
    };
    /**
     * Runs a control transfer that is submitted, WAITED FOR, and then
     * ABANDONED — the pattern a request whose reply never comes needs.
     *
     * NOT part of the spec's transport either, and it is the OTHER half of
     * what `controlTransferInAbort` covers: that one submits a transfer the
     * DEVICE sends and reaps what arrived, this one submits a transfer the
     * HOST sends, lets the device work on it, and throws it away.
     *
     * A transport that cannot do it simply does not have this method.
     */
    controlTransferOutSubmit?(parameters: TransportControlSubmitParameters): {
        readonly status: number;
        readonly pending: boolean;
    };
    /** Runs a transfer on a bulk or interrupt endpoint. */
    transfer(transfer: TransportTransfer): TransportInResult | TransportOutResult;
    /** Resets the device. */
    reset(): void;
    /** Clears a halted endpoint. */
    clearHalt(endpoint: number): void;
    /** The device's currently active configuration value. */
    activeConfiguration(): number | undefined;
    /** Selects a configuration. */
    selectConfiguration(configurationValue: number): void;
}
