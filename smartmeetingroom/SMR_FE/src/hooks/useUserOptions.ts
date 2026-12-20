import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { userService } from "@/services/userService";

/** Search người dùng có debounce — dùng chung cho UserSelect / UserMultiSelect. */
export function useUserOptions() {
  const [input, setInput] = useState("");
  const [debounced, setDebounced] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(input), 300);
    return () => clearTimeout(timer);
  }, [input]);

  const { data: users, isFetching } = useQuery({
    queryKey: ["users-search", debounced],
    queryFn: () => userService.search(debounced),
    retry: false,
  });

  const options = useMemo(
    () =>
      (users ?? []).map((u) => ({
        value: u.id,
        label: u.is_guest ? `${u.ho_va_ten} (${u.email}) · Khách` : `${u.ho_va_ten} (${u.email})`,
      })),
    [users],
  );

  return { options, users: users ?? [], isFetching, onSearch: setInput, searchText: input };
}
