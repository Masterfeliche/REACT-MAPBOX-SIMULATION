import React, { useState, useEffect } from 'react'
import mapboxgl from 'mapbox-gl'
import 'mapbox-gl/dist/mapbox-gl.css'

const Houses: React.FC = () => {
    const [data, setData] = useState(null);
    const [error, setError] = useState<Error | null>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        const fetchData = async () => {
            try {
                const url = "http://127.0.0.1:8000/housing_address";
                const response = await fetch(url);
                if (!response.ok) {
                    throw new Error(`HTTP error! status: ${response.status}`)
                }
                const result = await response.json();
                console.log(result)
                setData(result);
                console.log(typeof(result))
            } catch(error) {
                setError(error as Error);
            } finally {
                setLoading(false)
            }
        };
        fetchData();
    }, []);

    // You can render loading, error, or data here
    return (
      <>
      <div className="grid grid-flow-row grid-col-4 gap-4">
      {data.map((address, index) => (
        <div className='grid '>
        <button
          key={index}
          className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700"
          onClick={() => alert(`You clicked: ${address}`)}
        >
          {address}
        </button>
        </div>
      ))}
    </div>

      </>
    );
}

export default Houses;



