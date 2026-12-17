// Micrófono → PCM de 16 bits a 16 kHz, en trozos de 40 ms, para Guzzi por voz
// (components/empresas/GuzziVoz.tsx). El contexto de audio va a la frecuencia
// del aparato (44,1 o 48 kHz): aquí se baja a 16 kHz promediando cada tramo.
class GuzziMicrofono extends AudioWorkletProcessor {
  constructor() {
    super();
    this.razon = sampleRate / 16000;
    this.acum = 0;
    this.cuenta = 0;
    this.falta = this.razon;
    this.trozo = new Int16Array(640);
    this.n = 0;
  }

  process(inputs) {
    const canal = inputs[0] && inputs[0][0];
    if (!canal) return true;
    for (let i = 0; i < canal.length; i++) {
      this.acum += canal[i];
      this.cuenta++;
      this.falta -= 1;
      if (this.falta > 0) continue;
      const v = Math.max(-1, Math.min(1, this.acum / this.cuenta));
      this.trozo[this.n++] = v < 0 ? v * 0x8000 : v * 0x7fff;
      this.acum = 0;
      this.cuenta = 0;
      this.falta += this.razon;
      if (this.n === this.trozo.length) {
        this.port.postMessage(this.trozo.buffer, [this.trozo.buffer]);
        this.trozo = new Int16Array(640);
        this.n = 0;
      }
    }
    return true;
  }
}

registerProcessor("guzzi-microfono", GuzziMicrofono);
