/** Limit each explicit FFmpeg input to local file/pipe protocols, including
 * nested network references opened by a demuxer. Filter arguments are built
 * separately from typed numeric parameters. This is not an OS firewall.
 */
export function localMediaInputArgs(argv: readonly string[]): string[] {
  const result: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const value = argv[i];
    if (value === "-i") {
      if (i + 1 >= argv.length) throw new Error("Missing FFmpeg input.");
      result.push("-protocol_whitelist", "file,pipe", value, argv[++i]);
    } else {
      result.push(value);
    }
  }
  return result;
}
